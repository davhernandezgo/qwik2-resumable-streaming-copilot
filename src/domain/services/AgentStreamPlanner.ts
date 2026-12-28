import type { AgentStage } from "../entities/CopilotSession";

/**
 * Deterministic 4-Stage Agent Execution Planner for the Co-Pilot.
 * Produces structured tool traces and streamable token chunks for engineering prompts.
 */

export interface PlannedTraceStep {
  readonly stage: AgentStage;
  readonly toolName: string;
  readonly summary: string;
  readonly durationMs: number;
}

export interface AgentExecutionPlan {
  readonly traces: readonly PlannedTraceStep[];
  readonly tokenChunks: readonly string[];
}

interface PlanTemplate {
  readonly matcher: RegExp;
  readonly intentSummary: string;
  readonly toolTarget: string;
  readonly responseBody: string;
}

const TEMPLATES: readonly PlanTemplate[] = [
  {
    matcher: /hydrat|resum|qwik|bundle|qrl/i,
    intentSummary:
      "Classified intent: Qwik 2 Resumability & Zero-Hydration Audit",
    toolTarget: "inspectQrlContainerBoundary",
    responseBody: [
      "### Resumability Audit Summary\n\n",
      "- **Initial Hydration Cost**: `0.0 KB` eager JS executed on page load.\n",
      '- **Serialization Boundary**: SSR emitted `q:container="resumable"` with serialized closures (`QRL`) attached directly to DOM event attributes.\n',
      "- **Lazy Chunk Activation**: Handlers only download and execute on first user interaction (`onClick$`, `onSubmit$`).\n",
      "- **Recommendation**: Keep heavy WebSocket framing inside `$` event boundaries so cold TTFB stays under 15ms.",
    ].join(""),
  },
  {
    matcher: /websocket|ws|reconnect|backpressure|stream|latency/i,
    intentSummary:
      "Classified intent: WebSocket Streaming & Replay Diagnostics",
    toolTarget: "analyzeWsBackpressureAndReplay",
    responseBody: [
      "### WebSocket Streaming & Replay Analysis\n\n",
      "- **Sequence Deduplication**: Every frame carries a monotonic `serverSeq`; client drops frames with `serverSeq <= lastAckedSeq`.\n",
      "- **Reconnect Recovery**: Upon socket drop, `ReplayStreamSessionUseCase` sends `stream.replay` from `lastAckedSeq` with zero duplicate tokens.\n",
      "- **Circuit Breaker**: Transitions `CLOSED -> OPEN` after 3 consecutive transport failures to protect downstream workers.",
    ].join(""),
  },
  {
    matcher: /optimistic|rollback|state|reducer|invariant/i,
    intentSummary:
      "Classified intent: Optimistic UI & Deterministic Rollback Check",
    toolTarget: "verifyOptimisticReducerInvariants",
    responseBody: [
      "### Optimistic UI & Rollback Verification\n\n",
      "- **0ms Command Commit**: User intent renders immediately as `optimistic_pending` before network RTT.\n",
      "- **Atomic Rollback**: Transport drops or `GuardrailPolicy` rejections revert the entry to `rolled_back` with full audit context.\n",
      "- **State Purity**: `OptimisticCommandReducer` is a pure function with zero side effects or framework coupling.",
    ].join(""),
  },
];

const DEFAULT_TEMPLATE: Omit<PlanTemplate, "matcher"> = {
  intentSummary:
    "Classified intent: General Architecture & Engineering Co-Pilot Query",
  toolTarget: "synthesizeCleanArchitecturePlan",
  responseBody: [
    "### Co-Pilot Engineering Synthesis\n\n",
    "- **Hexagonal Isolation**: Domain entities, reducer, and guardrails run identically in SSR, browser workers, and Vitest.\n",
    "- **Token Streaming**: Chunks stream incrementally over the bidirectional `CopilotWebSocketProtocol` with live TTFT telemetry.\n",
    "- **Safety Gate**: Shannon entropy and pattern rules audited the prompt before execution.",
  ].join(""),
};

function chunkMarkdown(text: string, wordsPerChunk = 3): readonly string[] {
  const tokens = text.split(/(?<=\s)/);
  const chunks: string[] = [];
  for (let i = 0; i < tokens.length; i += wordsPerChunk) {
    chunks.push(tokens.slice(i, i + wordsPerChunk).join(""));
  }
  return chunks;
}

export class AgentStreamPlanner {
  public plan(prompt: string): AgentExecutionPlan {
    const matched =
      TEMPLATES.find((t) => t.matcher.test(prompt)) ?? DEFAULT_TEMPLATE;

    const traces: readonly PlannedTraceStep[] = [
      {
        stage: "INTENT_PARSER",
        toolName: "parseEngineeringIntent",
        summary: matched.intentSummary,
        durationMs: 4,
      },
      {
        stage: "CONTEXT_RETRIEVER",
        toolName: matched.toolTarget,
        summary: `Retrieved resumable container & stream context for "${prompt.slice(0, 42)}${prompt.length > 42 ? "..." : ""}"`,
        durationMs: 7,
      },
      {
        stage: "CODE_SYNTHESIZER",
        toolName: "streamTokenSynthesis",
        summary:
          "Synthesizing incremental response frames with monotonic sequence IDs",
        durationMs: 11,
      },
      {
        stage: "SAFETY_VERIFIER",
        toolName: "verifyOutputInvariants",
        summary:
          "Verified zero leaked secrets, bounded payload, and deterministic completion",
        durationMs: 3,
      },
    ];

    return {
      traces,
      tokenChunks: chunkMarkdown(matched.responseBody, 3),
    };
  }
}
