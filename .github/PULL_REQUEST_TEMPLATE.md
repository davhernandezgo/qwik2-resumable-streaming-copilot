## Summary

<!-- Concise summary of the Qwik 2 resumability feature, WebSocket streaming protocol change, optimistic UI rollback fix, or CI/CD improvement. -->

## Scope

- [ ] Domain core (`src/domain/`) — entities, deterministic reducer, guardrails, ports
- [ ] Application use cases (`src/application/`) — optimistic command dispatch, replay, snapshot
- [ ] Infrastructure adapters (`src/infrastructure/`) — WebSocket transport, WS server, resilience
- [ ] Qwik 2 resumable UI & routes (`src/components/`, `src/routes/`)
- [ ] Automated tests & coverage (`tests/`)
- [ ] CI/CD, Docker, or documentation (`README.md`)

## Verification Checklist

- [ ] `npm run lint` (ESLint + Qwik 2 rules) passes with 0 errors
- [ ] `npm run typecheck` (`tsc --noEmit`) passes with 0 errors
- [ ] `npm run test:coverage` (Vitest) passes with coverage thresholds
- [ ] `npm run build` (Qwik 2 client + SSR preview build) succeeds
- [ ] `docker build` succeeds cleanly (when `Dockerfile` is present)
