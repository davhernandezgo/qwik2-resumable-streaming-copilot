import type {
  AgentToolTrace,
  CircuitBreakerState,
  CopilotCommand,
  CopilotMetrics,
  CopilotSessionState,
  RollbackRecord,
  TransportMode,
} from "../entities/CopilotSession";

/**
 * Pure deterministic reducer managing Optimistic UI command lifecycles,
 * idempotent WebSocket stream assembly, latency metrics, and rollbacks.
 */

export function createInitialSessionState(
  sessionId: string,
  transportMode: TransportMode = "simulated",
  seedCommands: readonly CopilotCommand[] = [],
): CopilotSessionState {
  return {
    sessionId,
    transportMode,
    connectionStatus: "connected",
    circuitState: "CLOSED",
    commands: seedCommands,
    metrics: recomputeMetrics(seedCommands, 0, 0),
    faultInjectionEnabled: false,
  };
}

function recomputeMetrics(
  commands: readonly CopilotCommand[],
  lastAckedSeq: number,
  lazyChunksActivated: number,
): CopilotMetrics {
  const verified = commands.filter((c) => c.status === "verified");
  const rolledBack = commands.filter((c) => c.status === "rolled_back");

  let lastTtftMs: number | null = null;
  for (let i = commands.length - 1; i >= 0; i--) {
    const cmd = commands[i];
    if (cmd && cmd.firstTokenAt !== null) {
      lastTtftMs = Math.max(0, cmd.firstTokenAt - cmd.createdAt);
      break;
    }
  }

  let totalTokens = 0;
  let totalSeconds = 0;
  for (const cmd of verified) {
    if (cmd.completedAt !== null && cmd.firstTokenAt !== null) {
      const spanSec = Math.max(
        0.05,
        (cmd.completedAt - cmd.firstTokenAt) / 1000,
      );
      totalTokens += cmd.tokenCount;
      totalSeconds += spanSec;
    }
  }

  const avgTokensPerSec =
    totalSeconds > 0 ? Number((totalTokens / totalSeconds).toFixed(1)) : 0;

  return {
    hydrationJsBytes: 0,
    totalCommands: commands.length,
    verifiedCommands: verified.length,
    rolledBackCommands: rolledBack.length,
    lastTtftMs,
    avgTokensPerSec,
    lastAckedSeq,
    lazyChunksActivated,
  };
}

function updateCommandById(
  commands: readonly CopilotCommand[],
  commandId: string,
  updater: (cmd: CopilotCommand) => CopilotCommand,
): readonly CopilotCommand[] {
  return commands.map((cmd) => (cmd.id === commandId ? updater(cmd) : cmd));
}

export function applyOptimisticSubmit(
  state: CopilotSessionState,
  params: {
    readonly id: string;
    readonly prompt: string;
    readonly now: number;
  },
): CopilotSessionState {
  if (state.commands.some((c) => c.id === params.id)) {
    return state;
  }

  const nextClientSeq = state.commands.length + 1;
  const optimisticCommand: CopilotCommand = {
    id: params.id,
    clientSeq: nextClientSeq,
    prompt: params.prompt,
    status: "optimistic_pending",
    optimisticLabel: "Optimistic commit (0ms) — awaiting stream ACK",
    outputTokens: "",
    tokenCount: 0,
    traces: [],
    createdAt: params.now,
    firstTokenAt: null,
    completedAt: null,
    lastServerSeq: state.metrics.lastAckedSeq,
  };

  const commands = [...state.commands, optimisticCommand];
  return {
    ...state,
    commands,
    metrics: recomputeMetrics(
      commands,
      state.metrics.lastAckedSeq,
      state.metrics.lazyChunksActivated + 1,
    ),
  };
}

export function applyStreamAck(
  state: CopilotSessionState,
  commandId: string,
  serverSeq: number,
): CopilotSessionState {
  if (serverSeq <= state.metrics.lastAckedSeq) {
    return state;
  }

  const commands = updateCommandById(state.commands, commandId, (cmd) => {
    if (cmd.status === "rolled_back" || cmd.status === "verified") return cmd;
    return {
      ...cmd,
      status: "streaming",
      optimisticLabel: "Stream ACK confirmed — receiving tokens",
      lastServerSeq: serverSeq,
    };
  });

  return {
    ...state,
    commands,
    metrics: recomputeMetrics(
      commands,
      serverSeq,
      state.metrics.lazyChunksActivated,
    ),
  };
}

export function applyStreamToolTrace(
  state: CopilotSessionState,
  commandId: string,
  trace: AgentToolTrace,
  serverSeq: number,
): CopilotSessionState {
  if (serverSeq <= state.metrics.lastAckedSeq) {
    return state;
  }

  const commands = updateCommandById(state.commands, commandId, (cmd) => {
    if (cmd.status === "rolled_back") return cmd;
    if (cmd.traces.some((t) => t.id === trace.id)) return cmd;
    return {
      ...cmd,
      status: "streaming",
      traces: [...cmd.traces, trace],
      lastServerSeq: serverSeq,
    };
  });

  return {
    ...state,
    commands,
    metrics: recomputeMetrics(
      commands,
      serverSeq,
      state.metrics.lazyChunksActivated,
    ),
  };
}

export function applyStreamTokenChunk(
  state: CopilotSessionState,
  params: {
    readonly commandId: string;
    readonly tokenDelta: string;
    readonly serverSeq: number;
    readonly now: number;
  },
): CopilotSessionState {
  if (params.serverSeq <= state.metrics.lastAckedSeq) {
    return state;
  }

  const commands = updateCommandById(
    state.commands,
    params.commandId,
    (cmd) => {
      if (cmd.status === "rolled_back" || cmd.status === "verified") return cmd;
      const deltaTokens =
        params.tokenDelta.trim().length > 0
          ? params.tokenDelta.trim().split(/\s+/).length
          : 1;
      return {
        ...cmd,
        status: "streaming",
        outputTokens: `${cmd.outputTokens}${params.tokenDelta}`,
        tokenCount: cmd.tokenCount + deltaTokens,
        firstTokenAt: cmd.firstTokenAt ?? params.now,
        lastServerSeq: params.serverSeq,
      };
    },
  );

  return {
    ...state,
    commands,
    metrics: recomputeMetrics(
      commands,
      params.serverSeq,
      state.metrics.lazyChunksActivated,
    ),
  };
}

export function applyStreamComplete(
  state: CopilotSessionState,
  params: {
    readonly commandId: string;
    readonly serverSeq: number;
    readonly now: number;
  },
): CopilotSessionState {
  const nextSeq = Math.max(state.metrics.lastAckedSeq, params.serverSeq);
  const commands = updateCommandById(
    state.commands,
    params.commandId,
    (cmd) => {
      if (cmd.status === "rolled_back") return cmd;
      return {
        ...cmd,
        status: "verified",
        optimisticLabel: "Verified & committed via stream",
        firstTokenAt: cmd.firstTokenAt ?? params.now,
        completedAt: params.now,
        lastServerSeq: nextSeq,
      };
    },
  );

  return {
    ...state,
    commands,
    metrics: recomputeMetrics(
      commands,
      nextSeq,
      state.metrics.lazyChunksActivated,
    ),
  };
}

export function applyOptimisticRollback(
  state: CopilotSessionState,
  commandId: string,
  rollback: Omit<RollbackRecord, "previousCount">,
): CopilotSessionState {
  const verifiedCountBefore = state.commands.filter(
    (c) => c.status === "verified",
  ).length;

  const commands = updateCommandById(state.commands, commandId, (cmd) => ({
    ...cmd,
    status: "rolled_back",
    optimisticLabel: `Rolled back (${rollback.reasonCode})`,
    completedAt: rollback.rolledBackAt,
    rollback: {
      ...rollback,
      previousCount: verifiedCountBefore,
    },
  }));

  return {
    ...state,
    commands,
    metrics: recomputeMetrics(
      commands,
      state.metrics.lastAckedSeq,
      state.metrics.lazyChunksActivated,
    ),
  };
}

export function applyTransportStatus(
  state: CopilotSessionState,
  connectionStatus: CopilotSessionState["connectionStatus"],
  circuitState: CircuitBreakerState,
): CopilotSessionState {
  return {
    ...state,
    connectionStatus,
    circuitState,
  };
}
