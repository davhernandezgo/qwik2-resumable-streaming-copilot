/**
 * Core Domain Entities for the Qwik 2 Resumable Streaming Co-Pilot.
 * Strictly framework-agnostic (zero Qwik, Node, or DOM imports).
 */

export type CommandStatus =
  "optimistic_pending" | "streaming" | "verified" | "rolled_back" | "failed";

export type AgentStage =
  | "INTENT_PARSER"
  | "CONTEXT_RETRIEVER"
  | "CODE_SYNTHESIZER"
  | "SAFETY_VERIFIER";

export type TransportMode = "simulated" | "websocket";

export type CircuitBreakerState = "CLOSED" | "OPEN" | "HALF_OPEN";

export interface AgentToolTrace {
  readonly id: string;
  readonly stage: AgentStage;
  readonly toolName: string;
  readonly summary: string;
  readonly durationMs: number;
  readonly timestamp: number;
}

export interface RollbackRecord {
  readonly reasonCode:
    | "GUARDRAIL_BLOCKED"
    | "RATE_LIMITED"
    | "CIRCUIT_OPEN"
    | "TRANSPORT_ERROR"
    | "USER_CANCELLED";
  readonly message: string;
  readonly rolledBackAt: number;
  readonly previousCount: number;
}

export interface CopilotCommand {
  readonly id: string;
  readonly clientSeq: number;
  readonly prompt: string;
  readonly status: CommandStatus;
  readonly optimisticLabel: string;
  readonly outputTokens: string;
  readonly tokenCount: number;
  readonly traces: readonly AgentToolTrace[];
  readonly createdAt: number;
  readonly firstTokenAt: number | null;
  readonly completedAt: number | null;
  readonly lastServerSeq: number;
  readonly rollback?: RollbackRecord;
}

export interface CopilotMetrics {
  readonly hydrationJsBytes: 0;
  readonly totalCommands: number;
  readonly verifiedCommands: number;
  readonly rolledBackCommands: number;
  readonly lastTtftMs: number | null;
  readonly avgTokensPerSec: number;
  readonly lastAckedSeq: number;
  readonly lazyChunksActivated: number;
}

export interface CopilotSessionState {
  readonly sessionId: string;
  readonly transportMode: TransportMode;
  readonly connectionStatus:
    "connected" | "connecting" | "reconnecting" | "disconnected";
  readonly circuitState: CircuitBreakerState;
  readonly commands: readonly CopilotCommand[];
  readonly metrics: CopilotMetrics;
  readonly faultInjectionEnabled: boolean;
}

export interface ResumableSnapshot {
  readonly version: "qwik2-resumable-v1";
  readonly exportedAt: number;
  readonly session: CopilotSessionState;
  readonly checksum?: string;
}
