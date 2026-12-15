import { component$, type QRL } from "@qwik.dev/core";
import type { CopilotCommand } from "../domain/entities/CopilotSession";

export interface CommandTimelineProps {
  readonly commands: readonly CopilotCommand[];
  readonly onCancel$: QRL<(commandId: string) => void>;
}

function getStatusPillClass(status: CopilotCommand["status"]): string {
  switch (status) {
    case "verified":
      return "pill pill--ok";
    case "rolled_back":
    case "failed":
      return "pill pill--err";
    default:
      return "pill pill--warn";
  }
}

export const CommandTimeline = component$<CommandTimelineProps>(
  ({ commands, onCancel$ }) => {
    const ordered = [...commands].reverse();

    return (
      <section class="panel" aria-label="Optimistic Command Stream">
        <div class="controls-bar">
          <h2 style={{ margin: 0, fontSize: "1.05rem" }}>
            Optimistic Command & Streaming Timeline
          </h2>
          <span class="pill">{commands.length} commands in container</span>
        </div>

        <div class="timeline">
          {ordered.map((cmd) => (
            <article
              key={cmd.id}
              class={`cmd-card ${cmd.status === "rolled_back" ? "cmd-card--rolled_back" : ""} ${cmd.status === "streaming" ? "cmd-card--streaming" : ""}`}
            >
              <div class="cmd-header">
                <div class="cmd-prompt">&gt; {cmd.prompt}</div>
                <div class="pill-row">
                  <span class="pill">seq #{cmd.clientSeq}</span>
                  <span class={getStatusPillClass(cmd.status)}>
                    {cmd.status.toUpperCase()}
                  </span>
                  {cmd.status === "streaming" && (
                    <button
                      type="button"
                      class="btn btn--danger"
                      onClick$={() => onCancel$(cmd.id)}
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>

              <div
                style={{
                  fontSize: "0.78rem",
                  color: "var(--text-secondary)",
                  marginBottom: "0.5rem",
                }}
              >
                {cmd.optimisticLabel} · {cmd.tokenCount} tokens · serverSeq{" "}
                {cmd.lastServerSeq}
              </div>

              {cmd.traces.length > 0 && (
                <div class="trace-list">
                  {cmd.traces.map((trace) => (
                    <div key={trace.id} class="trace-item">
                      <div class="trace-stage">
                        {trace.stage} ({trace.durationMs}ms)
                      </div>
                      <div style={{ color: "var(--text-secondary)" }}>
                        {trace.toolName}: {trace.summary}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {cmd.outputTokens && (
                <div class="output-box">{cmd.outputTokens}</div>
              )}

              {cmd.rollback && (
                <div class="rollback-banner">
                  <strong>ROLLBACK [{cmd.rollback.reasonCode}]:</strong>{" "}
                  {cmd.rollback.message}
                </div>
              )}
            </article>
          ))}
        </div>
      </section>
    );
  },
);
