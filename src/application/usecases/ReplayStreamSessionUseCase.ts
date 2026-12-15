import type { CopilotSessionState } from "../../domain/entities/CopilotSession";
import type { ICopilotTransport } from "../../domain/ports/ICopilotTransport";

/**
 * Re-synchronizes stream frames after transient WebSocket disconnections
 * using the last acknowledged monotonic sequence number.
 */
export class ReplayStreamSessionUseCase {
  constructor(private readonly transport: ICopilotTransport) {}

  public async execute(state: CopilotSessionState): Promise<void> {
    await this.transport.connect();
    await this.transport.requestReplay(state.metrics.lastAckedSeq);
  }
}
