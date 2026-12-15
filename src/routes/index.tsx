import { component$ } from "@qwik.dev/core";
import { routeLoader$, type DocumentHead } from "@qwik.dev/router";
import { CopilotWorkbench } from "../components/CopilotWorkbench";
import type { CopilotCommand } from "../domain/entities/CopilotSession";
import { createInitialSessionState } from "../domain/services/OptimisticCommandReducer";

export const useInitialCopilotSession = routeLoader$(() => {
  const now = Date.now();
  const seedCommand: CopilotCommand = {
    id: "cmd-ssr-seed-1",
    clientSeq: 1,
    prompt: "Verify Qwik 2 SSR zero-hydration container bootstrap",
    status: "verified",
    optimisticLabel: "Verified during SSR pre-render (0 KB client JS)",
    outputTokens:
      "### Resumable Boot Complete\n\n- **Container State**: Serialized directly in HTML via Qwik 2 `q:container`.\n- **Hydration Tax**: `0.0 KB` downloaded until user interaction triggers lazy QRL execution.",
    tokenCount: 24,
    traces: [
      {
        id: "seed-trace-1",
        stage: "INTENT_PARSER",
        toolName: "parseEngineeringIntent",
        summary: "Initialized SSR resumable seed state",
        durationMs: 2,
        timestamp: now,
      },
      {
        id: "seed-trace-2",
        stage: "SAFETY_VERIFIER",
        toolName: "verifyOutputInvariants",
        summary: "Seed container verified deterministically",
        durationMs: 1,
        timestamp: now,
      },
    ],
    createdAt: now - 320,
    firstTokenAt: now - 305,
    completedAt: now - 120,
    lastServerSeq: 1,
  };

  return {
    session: createInitialSessionState("qwik2-session-ssr", "simulated", [
      seedCommand,
    ]),
    wsUrl: process.env.PUBLIC_COPILOT_WS_URL ?? "ws://localhost:8787",
  };
});

export default component$(() => {
  const loader = useInitialCopilotSession();

  return (
    <CopilotWorkbench
      initialSession={loader.value.session}
      wsUrl={loader.value.wsUrl}
    />
  );
});

export const head: DocumentHead = {
  title: "Qwik 2 Resumable Streaming Co-Pilot",
  meta: [
    {
      name: "description",
      content:
        "Zero-hydration Qwik 2 Resumable Streaming AI Co-Pilot with WebSockets, Optimistic UI rollback, and Clean Architecture.",
    },
  ],
};
