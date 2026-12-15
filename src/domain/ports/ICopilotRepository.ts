import type { ResumableSnapshot } from "../entities/CopilotSession";

export interface AuditLogEntry {
  readonly id: string;
  readonly commandId: string;
  readonly eventType: string;
  readonly detail: string;
  readonly timestamp: number;
}

export interface ICopilotRepository {
  saveSnapshot(snapshot: ResumableSnapshot): Promise<void>;
  loadSnapshot(sessionId: string): Promise<ResumableSnapshot | null>;
  appendAuditLog(entry: AuditLogEntry): Promise<void>;
  getAuditLogs(sessionId?: string): Promise<readonly AuditLogEntry[]>;
}
