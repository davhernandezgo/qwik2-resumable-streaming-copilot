import { describe, expect, it } from "vitest";
import {
  applyOptimisticRollback,
  applyOptimisticSubmit,
  applyStreamAck,
  applyStreamComplete,
  applyStreamTokenChunk,
  applyStreamToolTrace,
  createInitialSessionState,
} from "../../src/domain/services/OptimisticCommandReducer";

describe("OptimisticCommandReducer", () => {
  it("commits optimistic command immediately and streams tokens monotonically", () => {
    let state = createInitialSessionState("sess-1", "simulated");

    state = applyOptimisticSubmit(state, {
      id: "cmd-1",
      prompt: "Analyze resumability",
      now: 1000,
    });
    expect(state.commands).toHaveLength(1);
    expect(state.commands[0]?.status).toBe("optimistic_pending");
    expect(state.metrics.lazyChunksActivated).toBe(1);

    // Idempotent duplicate submit is ignored
    const dup = applyOptimisticSubmit(state, {
      id: "cmd-1",
      prompt: "Analyze resumability",
      now: 1005,
    });
    expect(dup.commands).toHaveLength(1);

    state = applyStreamAck(state, "cmd-1", 1);
    expect(state.commands[0]?.status).toBe("streaming");

    state = applyStreamToolTrace(
      state,
      "cmd-1",
      {
        id: "t-1",
        stage: "INTENT_PARSER",
        toolName: "parseEngineeringIntent",
        summary: "Parsed",
        durationMs: 4,
        timestamp: 1010,
      },
      2,
    );
    expect(state.commands[0]?.traces).toHaveLength(1);

    state = applyStreamTokenChunk(state, {
      commandId: "cmd-1",
      tokenDelta: "Zero hydration ",
      serverSeq: 3,
      now: 1020,
    });
    // Out-of-order / duplicate sequence is ignored
    state = applyStreamTokenChunk(state, {
      commandId: "cmd-1",
      tokenDelta: "DUPLICATE ",
      serverSeq: 3,
      now: 1025,
    });
    state = applyStreamTokenChunk(state, {
      commandId: "cmd-1",
      tokenDelta: "verified.",
      serverSeq: 4,
      now: 1040,
    });

    state = applyStreamComplete(state, {
      commandId: "cmd-1",
      serverSeq: 5,
      now: 1120,
    });

    expect(state.commands[0]?.status).toBe("verified");
    expect(state.commands[0]?.outputTokens).toBe("Zero hydration verified.");
    expect(state.metrics.lastTtftMs).toBe(20);
    expect(state.metrics.verifiedCommands).toBe(1);
    expect(state.metrics.lastAckedSeq).toBe(5);
  });

  it("executes deterministic rollback without corrupting prior verified count", () => {
    let state = createInitialSessionState("sess-2", "websocket");
    state = applyOptimisticSubmit(state, {
      id: "cmd-ok",
      prompt: "Check status",
      now: 100,
    });
    state = applyStreamComplete(state, {
      commandId: "cmd-ok",
      serverSeq: 1,
      now: 200,
    });

    state = applyOptimisticSubmit(state, {
      id: "cmd-bad",
      prompt: "Bad prompt",
      now: 300,
    });
    state = applyOptimisticRollback(state, "cmd-bad", {
      reasonCode: "GUARDRAIL_BLOCKED",
      message: "Blocked by safety policy",
      rolledBackAt: 305,
    });

    expect(state.commands[1]?.status).toBe("rolled_back");
    expect(state.commands[1]?.rollback?.previousCount).toBe(1);
    expect(state.metrics.verifiedCommands).toBe(1);
    expect(state.metrics.rolledBackCommands).toBe(1);
  });
});
