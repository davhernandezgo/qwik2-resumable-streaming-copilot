import type { CircuitBreakerState } from "../../domain/entities/CopilotSession";
import type {
  CopilotEventListener,
  CopilotWireEvent,
  ICopilotTransport,
  SubmitTransportOptions,
} from "../../domain/ports/ICopilotTransport";
import { CircuitBreaker } from "../resilience/CircuitBreaker";
import {
  decodeServerFrame,
  encodeClientFrame,
  toCopilotWireEvent,
} from "./CopilotWebSocketProtocol";

export interface WebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: "open", listener: () => void): void;
  addEventListener(type: "close", listener: () => void): void;
  addEventListener(type: "error", listener: () => void): void;
  addEventListener(
    type: "message",
    listener: (event: { readonly data: unknown }) => void,
  ): void;
}

export interface WebSocketTransportOptions {
  readonly url: string;
  readonly webSocketFactory?: (url: string) => WebSocketLike;
  readonly connectTimeoutMs?: number;
}

const WS_OPEN = 1;

/**
 * Bidirectional WebSocket Co-Pilot Transport with Zod frame validation,
 * Circuit Breaker protection, and sequence-based replay recovery.
 */
export class WebSocketCopilotTransport implements ICopilotTransport {
  private socket: WebSocketLike | null = null;
  private readonly listeners = new Set<CopilotEventListener>();
  private readonly breaker = new CircuitBreaker({
    failureThreshold: 3,
    cooldownMs: 8000,
  });
  private readonly connectTimeoutMs: number;
  private readonly factory: (url: string) => WebSocketLike;
  private lastPongAt = Date.now();

  constructor(private readonly options: WebSocketTransportOptions) {
    this.connectTimeoutMs = options.connectTimeoutMs ?? 4000;
    this.factory =
      options.webSocketFactory ??
      ((url: string) => new WebSocket(url) as unknown as WebSocketLike);
  }

  public async connect(): Promise<void> {
    if (this.socket && this.socket.readyState === WS_OPEN) {
      return;
    }

    this.emit({
      type: "transport.state",
      connectionStatus: "connecting",
      circuitState: this.breaker.getState(),
    });

    await this.breaker.execute(
      () =>
        new Promise<void>((resolve, reject) => {
          const ws = this.factory(this.options.url);
          let settled = false;

          const timer = setTimeout(() => {
            if (!settled) {
              settled = true;
              try {
                ws.close(4000, "Connect timeout");
              } catch {
                // ignore close errors during timeout
              }
              reject(
                new Error(`WebSocket connect timeout (${this.options.url})`),
              );
            }
          }, this.connectTimeoutMs);

          ws.addEventListener("open", () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            this.socket = ws;
            this.lastPongAt = Date.now();
            this.emit({
              type: "transport.state",
              connectionStatus: "connected",
              circuitState: "CLOSED",
            });
            resolve();
          });

          ws.addEventListener("message", (event) => {
            const raw =
              typeof event.data === "string"
                ? event.data
                : String(event.data ?? "");
            try {
              const frame = decodeServerFrame(raw);
              if (frame.type === "heartbeat.pong") {
                this.lastPongAt = Date.now();
                return;
              }
              const wireEvent = toCopilotWireEvent(frame);
              if (wireEvent) {
                this.emit(wireEvent);
              }
            } catch {
              // Drop malformed frames safely without crashing the stream
            }
          });

          ws.addEventListener("error", () => {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              reject(
                new Error(`WebSocket connection error (${this.options.url})`),
              );
            }
          });

          ws.addEventListener("close", () => {
            if (this.socket === ws) {
              this.socket = null;
            }
            this.emit({
              type: "transport.state",
              connectionStatus: "disconnected",
              circuitState: this.breaker.getState(),
            });
          });
        }),
    );
  }

  public async disconnect(): Promise<void> {
    if (this.socket) {
      this.socket.close(1000, "Client disconnect");
      this.socket = null;
    }
    this.emit({
      type: "transport.state",
      connectionStatus: "disconnected",
      circuitState: this.breaker.getState(),
    });
  }

  public async submitCommand(
    commandId: string,
    prompt: string,
    options?: SubmitTransportOptions,
  ): Promise<void> {
    await this.breaker.execute(async () => {
      if (!this.socket || this.socket.readyState !== WS_OPEN) {
        await this.connect();
      }
      if (!this.socket || this.socket.readyState !== WS_OPEN) {
        throw new Error("WebSocket is not open after connect attempt.");
      }

      this.socket.send(
        encodeClientFrame({
          type: "cmd.submit",
          commandId,
          prompt,
          simulateDrop: options?.simulateDrop,
        }),
      );
    });
  }

  public async cancelCommand(commandId: string): Promise<void> {
    if (this.socket && this.socket.readyState === WS_OPEN) {
      this.socket.send(
        encodeClientFrame({
          type: "cmd.cancel",
          commandId,
        }),
      );
    }
  }

  public async requestReplay(fromSeq: number): Promise<void> {
    if (this.socket && this.socket.readyState === WS_OPEN) {
      this.socket.send(
        encodeClientFrame({
          type: "stream.replay",
          fromSeq,
        }),
      );
    }
  }

  public sendPing(): void {
    if (this.socket && this.socket.readyState === WS_OPEN) {
      this.socket.send(
        encodeClientFrame({
          type: "heartbeat.ping",
          ts: Date.now(),
        }),
      );
    }
  }

  public getLastPongAgeMs(): number {
    return Date.now() - this.lastPongAt;
  }

  public subscribe(listener: CopilotEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getCircuitState(): CircuitBreakerState {
    return this.breaker.getState();
  }

  private emit(event: CopilotWireEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }
}
