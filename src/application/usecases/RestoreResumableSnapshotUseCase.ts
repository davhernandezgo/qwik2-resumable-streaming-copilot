import { z } from "zod";
import type {
  CopilotSessionState,
  ResumableSnapshot,
} from "../../domain/entities/CopilotSession";
import type { ICopilotRepository } from "../../domain/ports/ICopilotRepository";
import { computeSnapshotChecksum } from "./ExportResumableSnapshotUseCase";

const RollbackRecordSchema = z.object({
  reasonCode: z.enum([
    "GUARDRAIL_BLOCKED",
    "RATE_LIMITED",
    "CIRCUIT_OPEN",
    "TRANSPORT_ERROR",
    "USER_CANCELLED",
  ]),
  message: z.string(),
  rolledBackAt: z.number().nonnegative(),
  previousCount: z.number().int().nonnegative(),
});

const AgentToolTraceSchema = z.object({
  id: z.string().min(1),
  stage: z.enum([
    "INTENT_PARSER",
    "CONTEXT_RETRIEVER",
    "CODE_SYNTHESIZER",
    "SAFETY_VERIFIER",
  ]),
  toolName: z.string().min(1),
  summary: z.string(),
  durationMs: z.number().nonnegative(),
  timestamp: z.number().nonnegative(),
});

const CopilotCommandSchema = z.object({
  id: z.string().min(1),
  clientSeq: z.number().int().nonnegative(),
  prompt: z.string().min(1),
  status: z.enum([
    "optimistic_pending",
    "streaming",
    "verified",
    "rolled_back",
    "failed",
  ]),
  optimisticLabel: z.string(),
  outputTokens: z.string(),
  tokenCount: z.number().int().nonnegative(),
  traces: z.array(AgentToolTraceSchema),
  createdAt: z.number().nonnegative(),
  firstTokenAt: z.number().nonnegative().nullable(),
  completedAt: z.number().nonnegative().nullable(),
  lastServerSeq: z.number().int().nonnegative(),
  rollback: RollbackRecordSchema.optional(),
});

export const ResumableSnapshotSchema = z.object({
  version: z.literal("qwik2-resumable-v1"),
  exportedAt: z.number().nonnegative(),
  checksum: z.string().min(8).optional(),
  session: z.object({
    sessionId: z.string().min(1),
    transportMode: z.enum(["simulated", "websocket"]),
    connectionStatus: z.enum([
      "connected",
      "connecting",
      "reconnecting",
      "disconnected",
    ]),
    circuitState: z.enum(["CLOSED", "OPEN", "HALF_OPEN"]),
    commands: z.array(CopilotCommandSchema),
    metrics: z.object({
      hydrationJsBytes: z.literal(0),
      totalCommands: z.number().int().nonnegative(),
      verifiedCommands: z.number().int().nonnegative(),
      rolledBackCommands: z.number().int().nonnegative(),
      lastTtftMs: z.number().nonnegative().nullable(),
      avgTokensPerSec: z.number().nonnegative(),
      lastAckedSeq: z.number().int().nonnegative(),
      lazyChunksActivated: z.number().int().nonnegative(),
    }),
    faultInjectionEnabled: z.boolean(),
  }),
});

export class SnapshotIntegrityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SnapshotIntegrityError";
  }
}

export interface RestoreSnapshotResult {
  readonly session: CopilotSessionState;
  readonly exportedAt: number;
  readonly integrityVerified: boolean;
}

/**
 * Validates and restores a serialized Qwik 2 ResumableSnapshot from storage,
 * verifying structural integrity (Zod + checksum) and resetting transient
 * transport state for safe cold-start resumption.
 */
export class RestoreResumableSnapshotUseCase {
  constructor(private readonly repository: ICopilotRepository) {}

  public async fromSessionId(
    sessionId: string,
  ): Promise<RestoreSnapshotResult | null> {
    if (!sessionId.trim()) {
      throw new SnapshotIntegrityError("sessionId must be a non-empty string.");
    }
    const stored = await this.repository.loadSnapshot(sessionId);
    if (!stored) {
      return null;
    }
    return this.fromSnapshot(stored);
  }

  public fromSnapshot(rawSnapshot: unknown): RestoreSnapshotResult {
    const parsed = ResumableSnapshotSchema.safeParse(rawSnapshot);
    if (!parsed.success) {
      throw new SnapshotIntegrityError(
        `Invalid resumable snapshot schema: ${parsed.error.issues[0]?.message ?? "unknown validation error"}`,
      );
    }

    const snapshot: ResumableSnapshot = parsed.data;
    let integrityVerified = false;

    if (snapshot.checksum !== undefined) {
      const expected = computeSnapshotChecksum({
        version: snapshot.version,
        exportedAt: snapshot.exportedAt,
        session: snapshot.session,
      });
      if (snapshot.checksum !== expected) {
        throw new SnapshotIntegrityError(
          `Snapshot checksum mismatch for session "${snapshot.session.sessionId}".`,
        );
      }
      integrityVerified = true;
    }

    // Cold SSR handoff must not report an active live socket before lazy connect.
    const normalizedSession: CopilotSessionState = {
      ...snapshot.session,
      connectionStatus: "disconnected",
      circuitState: "CLOSED",
    };

    return {
      session: normalizedSession,
      exportedAt: snapshot.exportedAt,
      integrityVerified,
    };
  }
}
