import { component$ } from "@qwik.dev/core";
import type { CopilotSessionState } from "../domain/entities/CopilotSession";

export interface ResumabilityHudProps {
  readonly session: CopilotSessionState;
}

export const ResumabilityHud = component$<ResumabilityHudProps>(
  ({ session }) => {
    const { metrics } = session;

    return (
      <section class="hud-grid" aria-label="Resumability Telemetry HUD">
        <div class="hud-card">
          <div class="hud-label">Initial Hydration JS</div>
          <div class="hud-value hud-value--green">
            {metrics.hydrationJsBytes}.0 KB
          </div>
        </div>
        <div class="hud-card">
          <div class="hud-label">Lazy QRL Activations</div>
          <div class="hud-value hud-value--purple">
            {metrics.lazyChunksActivated}
          </div>
        </div>
        <div class="hud-card">
          <div class="hud-label">Last TTFT</div>
          <div class="hud-value hud-value--cyan">
            {metrics.lastTtftMs !== null ? `${metrics.lastTtftMs} ms` : "—"}
          </div>
        </div>
        <div class="hud-card">
          <div class="hud-label">Throughput</div>
          <div class="hud-value">{metrics.avgTokensPerSec} tok/s</div>
        </div>
        <div class="hud-card">
          <div class="hud-label">Verified / Rolled Back</div>
          <div class="hud-value">
            {metrics.verifiedCommands} / {metrics.rolledBackCommands}
          </div>
        </div>
        <div class="hud-card">
          <div class="hud-label">Last Acked Seq</div>
          <div class="hud-value">#{metrics.lastAckedSeq}</div>
        </div>
      </section>
    );
  },
);
