import type {
  CopilotSessionState,
  ResumableSnapshot,
} from "../../domain/entities/CopilotSession";
import type { ICopilotRepository } from "../../domain/ports/ICopilotRepository";

/**
 * Computes a deterministic dual-32-bit FNV-1a integrity digest over the
 * canonical snapshot payload (zero Node/WebCrypto dependencies so Domain/Application stay pure).
 */
export function computeSnapshotChecksum(
  snapshot: Omit<ResumableSnapshot, "checksum">,
): string {
  const payload = JSON.stringify({
    version: snapshot.version,
    exportedAt: snapshot.exportedAt,
    session: snapshot.session,
  });

  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < payload.length; i++) {
    const code = payload.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }

  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

/**
 * Produces and persists a Qwik 2 serializable ResumableSnapshot
 * with an integrity checksum for zero-hydration SSR handoff and session auditing.
 */
export class ExportResumableSnapshotUseCase {
  constructor(private readonly repository: ICopilotRepository) {}

  public async execute(
    session: CopilotSessionState,
    now: number = Date.now(),
  ): Promise<ResumableSnapshot> {
    const baseSnapshot: Omit<ResumableSnapshot, "checksum"> = {
      version: "qwik2-resumable-v1",
      exportedAt: now,
      session,
    };
    const snapshot: ResumableSnapshot = {
      ...baseSnapshot,
      checksum: computeSnapshotChecksum(baseSnapshot),
    };
    await this.repository.saveSnapshot(snapshot);
    return snapshot;
  }
}
