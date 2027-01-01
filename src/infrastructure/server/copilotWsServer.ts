import { WebSocketServer, type WebSocket } from "ws";
import { AgentStreamPlanner } from "../../domain/services/AgentStreamPlanner";
import { GuardrailPolicy } from "../../domain/services/GuardrailPolicy";
import { TokenBucketLimiter } from "../resilience/TokenBucketLimiter";
import {
  decodeClientFrame,
  encodeServerFrame,
  type ServerWireFrame,
} from "../ws/CopilotWebSocketProtocol";

export interface CopilotWsServerOptions {
  readonly port?: number;
  readonly tokenIntervalMs?: number;
  readonly rateLimitCapacity?: number;
  readonly rateLimitRefillPerSec?: number;
}

export interface RunningCopilotWsServer {
  readonly port: number;
  close(): Promise<void>;
}

/**
 * Starts a bidirectional WebSocket Co-Pilot Server with Zod validation,
 * GuardrailPolicy enforcement, Token-Bucket rate limiting, and replay buffer.
 */
export async function startCopilotWsServer(
  options: CopilotWsServerOptions = {},
): Promise<RunningCopilotWsServer> {
  const port = options.port ?? Number(process.env.COPILOT_WS_PORT ?? 8787);
  const tokenIntervalMs = options.tokenIntervalMs ?? 20;
  const wss = new WebSocketServer({ port });

  const planner = new AgentStreamPlanner();
  const guardrail = new GuardrailPolicy();
  const replayBuffer: ServerWireFrame[] = [];
  let globalSeq = 0;

  const pushReplayFrame = (frame: ServerWireFrame): void => {
    replayBuffer.push(frame);
    if (replayBuffer.length > 500) {
      replayBuffer.shift();
    }
  };

  const sendFrame = (ws: WebSocket, frame: ServerWireFrame): void => {
    if (ws.readyState === ws.OPEN) {
      ws.send(encodeServerFrame(frame));
    }
  };

  wss.on("connection", (ws: WebSocket) => {
    const limiter = new TokenBucketLimiter({
      capacity: options.rateLimitCapacity ?? 10,
      refillPerSecond: options.rateLimitRefillPerSec ?? 5,
    });
    const cancelled = new Set<string>();

    ws.on("message", async (rawData) => {
      try {
        const frame = decodeClientFrame(rawData.toString());

        if (frame.type === "heartbeat.ping") {
          sendFrame(ws, { type: "heartbeat.pong", ts: frame.ts });
          return;
        }

        if (frame.type === "cmd.cancel") {
          cancelled.add(frame.commandId);
          return;
        }

        if (frame.type === "stream.replay") {
          for (const buffered of replayBuffer) {
            if ("serverSeq" in buffered && buffered.serverSeq > frame.fromSeq) {
              sendFrame(ws, buffered);
            }
          }
          return;
        }

        if (frame.type === "cmd.submit") {
          if (!limiter.tryConsume(1)) {
            sendFrame(ws, {
              type: "stream.rollback",
              commandId: frame.commandId,
              reasonCode: "RATE_LIMITED",
              message: "Server token bucket exhausted.",
              timestamp: Date.now(),
            });
            return;
          }

          const decision = guardrail.evaluate(frame.prompt);
          if (!decision.allowed) {
            sendFrame(ws, {
              type: "stream.rollback",
              commandId: frame.commandId,
              reasonCode: "GUARDRAIL_BLOCKED",
              message: `${decision.code}: ${decision.reason}`,
              timestamp: Date.now(),
            });
            return;
          }

          if (frame.simulateDrop) {
            sendFrame(ws, {
              type: "stream.rollback",
              commandId: frame.commandId,
              reasonCode: "TRANSPORT_ERROR",
              message:
                "Simulated server-side drop triggered optimistic rollback.",
              timestamp: Date.now(),
            });
            return;
          }

          const ack: ServerWireFrame = {
            type: "stream.ack",
            commandId: frame.commandId,
            serverSeq: ++globalSeq,
          };
          pushReplayFrame(ack);
          sendFrame(ws, ack);

          const plan = planner.plan(frame.prompt);

          const emitCancelledIfNeeded = (): boolean => {
            if (!cancelled.has(frame.commandId)) return false;
            cancelled.delete(frame.commandId);
            sendFrame(ws, {
              type: "stream.rollback",
              commandId: frame.commandId,
              reasonCode: "USER_CANCELLED",
              message: "Cancelled on client request.",
              timestamp: Date.now(),
            });
            return true;
          };

          for (let i = 0; i < plan.traces.length; i++) {
            if (emitCancelledIfNeeded()) return;
            const step = plan.traces[i];
            if (!step) continue;
            await new Promise((r) => setTimeout(r, tokenIntervalMs));
            if (emitCancelledIfNeeded()) return;
            const toolFrame: ServerWireFrame = {
              type: "stream.tool",
              commandId: frame.commandId,
              serverSeq: ++globalSeq,
              trace: {
                id: `${frame.commandId}-trace-${i}`,
                stage: step.stage,
                toolName: step.toolName,
                summary: step.summary,
                durationMs: step.durationMs,
                timestamp: Date.now(),
              },
            };
            pushReplayFrame(toolFrame);
            sendFrame(ws, toolFrame);
          }

          for (const chunk of plan.tokenChunks) {
            if (emitCancelledIfNeeded()) return;
            await new Promise((r) => setTimeout(r, tokenIntervalMs));
            if (emitCancelledIfNeeded()) return;
            const tokenFrame: ServerWireFrame = {
              type: "stream.token",
              commandId: frame.commandId,
              serverSeq: ++globalSeq,
              tokenDelta: chunk,
              timestamp: Date.now(),
            };
            pushReplayFrame(tokenFrame);
            sendFrame(ws, tokenFrame);
          }

          if (emitCancelledIfNeeded()) return;
          const completeFrame: ServerWireFrame = {
            type: "stream.complete",
            commandId: frame.commandId,
            serverSeq: ++globalSeq,
            timestamp: Date.now(),
          };
          pushReplayFrame(completeFrame);
          sendFrame(ws, completeFrame);
        }
      } catch (err) {
        if (ws.readyState === ws.OPEN) {
          ws.send(
            JSON.stringify({
              type: "error",
              message:
                err instanceof Error ? err.message : "Invalid wire frame",
            }),
          );
        }
      }
    });
  });

  await new Promise<void>((resolve) => {
    wss.once("listening", () => resolve());
  });

  const address = wss.address();
  const actualPort =
    typeof address === "object" && address !== null ? address.port : port;

  return {
    port: actualPort,
    close: () =>
      new Promise<void>((resolve, reject) => {
        for (const client of wss.clients) {
          client.terminate();
        }
        wss.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

// CLI entrypoint when executed directly via `npm run ws:server`
const isDirectEntry =
  typeof process !== "undefined" &&
  process.argv[1]?.includes("copilotWsServer");

if (isDirectEntry) {
  startCopilotWsServer().then((server) => {
    console.log(
      `[qwik2-copilot-ws] WebSocket Co-Pilot Server listening on ws://localhost:${server.port}`,
    );
  });
}
