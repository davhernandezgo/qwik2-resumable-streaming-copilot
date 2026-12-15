import { z } from "zod";
import type { CopilotWireEvent } from "../../domain/ports/ICopilotTransport";

/**
 * Strongly typed bidirectional WebSocket wire protocol validated by Zod.
 */

export const ClientFrameSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("cmd.submit"),
    commandId: z.string().min(1).max(128),
    prompt: z.string().min(1).max(2000),
    simulateDrop: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("cmd.cancel"),
    commandId: z.string().min(1).max(128),
  }),
  z.object({
    type: z.literal("stream.replay"),
    fromSeq: z.number().int().nonnegative(),
  }),
  z.object({
    type: z.literal("heartbeat.ping"),
    ts: z.number().nonnegative(),
  }),
]);

export type ClientWireFrame = z.infer<typeof ClientFrameSchema>;

const AgentStageSchema = z.enum([
  "INTENT_PARSER",
  "CONTEXT_RETRIEVER",
  "CODE_SYNTHESIZER",
  "SAFETY_VERIFIER",
]);

const AgentToolTraceSchema = z.object({
  id: z.string().min(1),
  stage: AgentStageSchema,
  toolName: z.string().min(1),
  summary: z.string(),
  durationMs: z.number().nonnegative(),
  timestamp: z.number().nonnegative(),
});

export const ServerFrameSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("stream.ack"),
    commandId: z.string().min(1),
    serverSeq: z.number().int().positive(),
  }),
  z.object({
    type: z.literal("stream.tool"),
    commandId: z.string().min(1),
    serverSeq: z.number().int().positive(),
    trace: AgentToolTraceSchema,
  }),
  z.object({
    type: z.literal("stream.token"),
    commandId: z.string().min(1),
    serverSeq: z.number().int().positive(),
    tokenDelta: z.string(),
    timestamp: z.number().nonnegative(),
  }),
  z.object({
    type: z.literal("stream.complete"),
    commandId: z.string().min(1),
    serverSeq: z.number().int().positive(),
    timestamp: z.number().nonnegative(),
  }),
  z.object({
    type: z.literal("stream.rollback"),
    commandId: z.string().min(1),
    reasonCode: z.enum([
      "GUARDRAIL_BLOCKED",
      "RATE_LIMITED",
      "CIRCUIT_OPEN",
      "TRANSPORT_ERROR",
      "USER_CANCELLED",
    ]),
    message: z.string(),
    timestamp: z.number().nonnegative(),
  }),
  z.object({
    type: z.literal("heartbeat.pong"),
    ts: z.number().nonnegative(),
  }),
]);

export type ServerWireFrame = z.infer<typeof ServerFrameSchema>;

export function encodeClientFrame(frame: ClientWireFrame): string {
  return JSON.stringify(ClientFrameSchema.parse(frame));
}

export function decodeClientFrame(raw: string): ClientWireFrame {
  const parsed: unknown = JSON.parse(raw);
  return ClientFrameSchema.parse(parsed);
}

export function encodeServerFrame(frame: ServerWireFrame): string {
  return JSON.stringify(ServerFrameSchema.parse(frame));
}

export function decodeServerFrame(raw: string): ServerWireFrame {
  const parsed: unknown = JSON.parse(raw);
  return ServerFrameSchema.parse(parsed);
}

export function toCopilotWireEvent(
  frame: ServerWireFrame,
): CopilotWireEvent | null {
  if (frame.type === "heartbeat.pong") {
    return null;
  }
  return frame;
}
