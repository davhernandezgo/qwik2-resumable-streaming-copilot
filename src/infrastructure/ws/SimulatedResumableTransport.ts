import type { CircuitBreakerState } from "../../domain/entities/CopilotSession";
import type {
  CopilotEventListener,
  CopilotWireEvent,
  ICopilotTransport,
  SubmitTransportOptions,
} from "../../domain/ports/ICopilotTransport";
import { AgentStreamPlanner } from "../../domain/services/AgentStreamPlanner";
import { CircuitBreaker } from "../resilience/CircuitBreaker";

export interface SimulatedTransportOptions {
  readonly tokenIntervalMs?: number;
}

/**
 * Deterministic in-process resumable transport using the exact same
 * CopilotWireEvent frames as the WebSocket server.
 */
export class SimulatedResumableTransport implements ICopilotTransport {
  private readonly listeners = new Set<CopilotEventListener>();
  private readonly planner = new AgentStreamPlanner();
  private readonly cancelledCommands = new Set<string>();
  private readonly eventLog: CopilotWireEvent[] = [];
  private readonly breaker = new CircuitBreaker({
    failureThreshold: 3,
    cooldownMs: 5000,
  });
  private seq = 0;
  private connected = false;
  private readonly tokenIntervalMs: number;

  constructor(options: SimulatedTransportOptions = {}) {
    this.tokenIntervalMs = options.tokenIntervalMs ?? 24;
  }

  public async connect(): Promise<void> {
    this.connected = true;
    this.emit({
      type: "transport.state",
      connectionStatus: "connected",
      circuitState: this.breaker.getState(),
    });
  }

  public async disconnect(): Promise<void> {
    this.connected = false;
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
    if (!this.connected) {
      await this.connect();
    }

    await this.breaker.execute(async () => {
      if (options?.simulateDrop) {
        this.emit({
          type: "transport.state",
          connectionStatus: "reconnecting",
          circuitState: this.breaker.getState(),
        });
        throw new Error(
          "Simulated WebSocket transport drop: triggering deterministic optimistic rollback.",
        );
      }

      this.cancelledCommands.delete(commandId);
      const plan = this.planner.plan(prompt);

      const ackEvent: CopilotWireEvent = {
        type: "stream.ack",
        commandId,
        serverSeq: ++this.seq,
      };
      this.recordAndEmit(ackEvent);

      for (let i = 0; i < plan.traces.length; i++) {
        if (this.cancelledCommands.has(commandId)) return;
        const step = plan.traces[i];
        if (!step) continue;
        await this.delay(this.tokenIntervalMs);
        this.recordAndEmit({
          type: "stream.tool",
          commandId,
          serverSeq: ++this.seq,
          trace: {
            id: `${commandId}-trace-${i}`,
            stage: step.stage,
            toolName: step.toolName,
            summary: step.summary,
            durationMs: step.durationMs,
            timestamp: Date.now(),
          },
        });
      }

      for (const chunk of plan.tokenChunks) {
        if (this.cancelledCommands.has(commandId)) {
          this.recordAndEmit({
            type: "stream.rollback",
            commandId,
            reasonCode: "USER_CANCELLED",
            message: "Stream cancelled by user.",
            timestamp: Date.now(),
          });
          return;
        }
        await this.delay(this.tokenIntervalMs);
        this.recordAndEmit({
          type: "stream.token",
          commandId,
          serverSeq: ++this.seq,
          tokenDelta: chunk,
          timestamp: Date.now(),
        });
      }

      this.recordAndEmit({
        type: "stream.complete",
        commandId,
        serverSeq: ++this.seq,
        timestamp: Date.now(),
      });
    });
  }

  public async cancelCommand(commandId: string): Promise<void> {
    this.cancelledCommands.add(commandId);
  }

  public async requestReplay(fromSeq: number): Promise<void> {
    for (const ev of this.eventLog) {
      if ("serverSeq" in ev && ev.serverSeq > fromSeq) {
        this.emit(ev);
      }
    }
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

  private recordAndEmit(event: CopilotWireEvent): void {
    this.eventLog.push(event);
    if (this.eventLog.length > 500) {
      this.eventLog.shift();
    }
    this.emit(event);
  }

  private emit(event: CopilotWireEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  private delay(ms: number): Promise<void> {
    if (ms <= 0) return Promise.resolve();
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
