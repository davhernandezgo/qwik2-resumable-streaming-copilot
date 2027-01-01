import type { CopilotSessionState } from "../../domain/entities/CopilotSession";
import type { ICopilotTransport } from "../../domain/ports/ICopilotTransport";

export interface ReplayStreamResult {
  readonly sessionId: string;
  readonly replayedFromSeq: number;
  readonly skippedBecauseCircuitOpen: boolean;
}

/**
 * Re-synchronizes stream frames after transient WebSocket disconnections
 * using the last acknowledged monotonic sequence number.
 */
export class ReplayStreamSessionUseCase {
  constructor(private readonly transport: ICopilotTransport) {}

  public async execute(
    state: CopilotSessionState,
  ): Promise<ReplayStreamResult> {
    const seq = state.metrics.lastAckedSeq;
    if (!Number.isSafeInteger(seq) || seq < 0) {
      throw new Error(
        `Invalid lastAckedSeq (${String(seq)}): expected a non-negative integer.`,
      );
    }

    if (state.circuitState === "OPEN") {
      return {
        sessionId: state.sessionId,
        replayedFromSeq: seq,
        skippedBecauseCircuitOpen: true,
      };
    }

    await this.transport.connect();
    await this.transport.requestReplay(seq);

    return {
      sessionId: state.sessionId,
      replayedFromSeq: seq,
      skippedBecauseCircuitOpen: false,
    };
  }
}
