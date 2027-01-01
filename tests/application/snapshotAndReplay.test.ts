import { describe, expect, it, vi } from "vitest";
import {
  computeSnapshotChecksum,
  ExportResumableSnapshotUseCase,
} from "../../src/application/usecases/ExportResumableSnapshotUseCase";
import { ReplayStreamSessionUseCase } from "../../src/application/usecases/ReplayStreamSessionUseCase";
import {
  RestoreResumableSnapshotUseCase,
  SnapshotIntegrityError,
} from "../../src/application/usecases/RestoreResumableSnapshotUseCase";
import type { ICopilotTransport } from "../../src/domain/ports/ICopilotTransport";
import { createInitialSessionState } from "../../src/domain/services/OptimisticCommandReducer";
import { InMemoryCopilotRepository } from "../../src/infrastructure/repository/InMemoryCopilotRepository";

describe("Snapshot Integrity & Replay Guardrails", () => {
  it("exports checksummed snapshot and restores with normalized cold-start state", async () => {
    const repo = new InMemoryCopilotRepository();
    const exporter = new ExportResumableSnapshotUseCase(repo);
    const restorer = new RestoreResumableSnapshotUseCase(repo);

    const liveSession = {
      ...createInitialSessionState("sess-snap-1", "websocket"),
      connectionStatus: "connected" as const,
      circuitState: "HALF_OPEN" as const,
    };

    const exported = await exporter.execute(liveSession, 1700000000);
    expect(exported.checksum).toBe(
      computeSnapshotChecksum({
        version: exported.version,
        exportedAt: exported.exportedAt,
        session: exported.session,
      }),
    );

    const restored = await restorer.fromSessionId("sess-snap-1");
    expect(restored).not.toBeNull();
    expect(restored?.integrityVerified).toBe(true);
    expect(restored?.exportedAt).toBe(1700000000);
    expect(restored?.session.connectionStatus).toBe("disconnected");
    expect(restored?.session.circuitState).toBe("CLOSED");
  });

  it("rejects tampered checksums, malformed schemas, and empty sessionIds", async () => {
    const repo = new InMemoryCopilotRepository();
    const exporter = new ExportResumableSnapshotUseCase(repo);
    const restorer = new RestoreResumableSnapshotUseCase(repo);

    const session = createInitialSessionState("sess-tamper", "simulated");
    const snapshot = await exporter.execute(session, 5000);

    await repo.saveSnapshot({
      ...snapshot,
      checksum: "deadbeef00000000",
    });

    await expect(restorer.fromSessionId("sess-tamper")).rejects.toThrow(
      SnapshotIntegrityError,
    );
    await expect(restorer.fromSessionId("   ")).rejects.toThrow(
      SnapshotIntegrityError,
    );
    expect(await restorer.fromSessionId("does-not-exist")).toBeNull();
    expect(() =>
      restorer.fromSnapshot({ version: "legacy-v0", session: {} }),
    ).toThrow(SnapshotIntegrityError);

    // Legacy snapshots without checksum are still schema-validated safely
    const legacy = restorer.fromSnapshot({
      version: "qwik2-resumable-v1",
      exportedAt: 42,
      session,
    });
    expect(legacy.integrityVerified).toBe(false);
    expect(legacy.session.sessionId).toBe("sess-tamper");
  });

  it("guards ReplayStreamSessionUseCase against invalid sequence numbers and open circuits", async () => {
    const connect = vi.fn(async () => {});
    const requestReplay = vi.fn(async () => {});
    const mockTransport: ICopilotTransport = {
      connect,
      disconnect: vi.fn(async () => {}),
      submitCommand: vi.fn(async () => {}),
      cancelCommand: vi.fn(async () => {}),
      requestReplay,
      subscribe: () => () => {},
      getCircuitState: () => "CLOSED",
    };

    const replay = new ReplayStreamSessionUseCase(mockTransport);
    const base = createInitialSessionState("sess-rep-guard", "websocket");

    await expect(
      replay.execute({
        ...base,
        metrics: { ...base.metrics, lastAckedSeq: -1 },
      }),
    ).rejects.toThrow(/Invalid lastAckedSeq/);

    const openResult = await replay.execute({
      ...base,
      circuitState: "OPEN",
      metrics: { ...base.metrics, lastAckedSeq: 7 },
    });
    expect(openResult.skippedBecauseCircuitOpen).toBe(true);
    expect(connect).not.toHaveBeenCalled();

    const okResult = await replay.execute({
      ...base,
      circuitState: "CLOSED",
      metrics: { ...base.metrics, lastAckedSeq: 7 },
    });
    expect(okResult).toEqual({
      sessionId: "sess-rep-guard",
      replayedFromSeq: 7,
      skippedBecauseCircuitOpen: false,
    });
    expect(connect).toHaveBeenCalledTimes(1);
    expect(requestReplay).toHaveBeenCalledWith(7);
  });
});
