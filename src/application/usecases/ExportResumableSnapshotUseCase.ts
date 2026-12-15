import type {
  CopilotSessionState,
  ResumableSnapshot,
} from "../../domain/entities/CopilotSession";
import type { ICopilotRepository } from "../../domain/ports/ICopilotRepository";

/**
 * Produces and persists a Qwik 2 serializable ResumableSnapshot
 * for zero-hydration SSR handoff and session auditing.
 */
export class ExportResumableSnapshotUseCase {
  constructor(private readonly repository: ICopilotRepository) {}

  public async execute(
    session: CopilotSessionState,
    now: number = Date.now(),
  ): Promise<ResumableSnapshot> {
    const snapshot: ResumableSnapshot = {
      version: "qwik2-resumable-v1",
      exportedAt: now,
      session,
    };
    await this.repository.saveSnapshot(snapshot);
    return snapshot;
  }
}
