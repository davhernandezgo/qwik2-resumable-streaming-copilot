import type { ResumableSnapshot } from "../../domain/entities/CopilotSession";
import type {
  AuditLogEntry,
  ICopilotRepository,
} from "../../domain/ports/ICopilotRepository";

export class InMemoryCopilotRepository implements ICopilotRepository {
  private readonly snapshots = new Map<string, ResumableSnapshot>();
  private readonly auditLogs: AuditLogEntry[] = [];

  public async saveSnapshot(snapshot: ResumableSnapshot): Promise<void> {
    this.snapshots.set(snapshot.session.sessionId, snapshot);
  }

  public async loadSnapshot(
    sessionId: string,
  ): Promise<ResumableSnapshot | null> {
    return this.snapshots.get(sessionId) ?? null;
  }

  public async appendAuditLog(entry: AuditLogEntry): Promise<void> {
    this.auditLogs.push(entry);
  }

  public async getAuditLogs(): Promise<readonly AuditLogEntry[]> {
    return [...this.auditLogs];
  }
}
