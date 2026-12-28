# Qwik 2 Resumable Streaming Co-Pilot

[![Qwik 2](https://img.shields.io/badge/Qwik-2.0.0--rc.6_Resumable-18B6F6?style=for-the-badge&logo=qwik&logoColor=white)](https://qwik.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9_Strict-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-8.3-646CFF?style=for-the-badge&logo=vite&logoColor=white)](https://vite.dev/)
[![WebSockets](https://img.shields.io/badge/Protocol-WebSocket_%2B_Zod-AC7EF4?style=for-the-badge)](https://github.com/websockets/ws)
[![Vitest](https://img.shields.io/badge/Tests-Vitest_Coverage-2EA44F?style=for-the-badge&logo=vitest&logoColor=white)](https://vitest.dev/)
[![CI](https://github.com/davhernandezgo/qwik2-resumable-streaming-copilot/actions/workflows/ci.yml/badge.svg)](https://github.com/davhernandezgo/qwik2-resumable-streaming-copilot/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=for-the-badge)](https://opensource.org/licenses/MIT)

> **Co-Piloto de Ingeniería en Tiempo Real con Cero Hidratación Inicial (`0.0 KB` JS en arranque)** construido sobre **Qwik 2 (`@qwik.dev/core` + `@qwik.dev/router`)**, **WebSockets bidireccionales validados con Zod**, **Optimistic UI con rollback determinista**, **Circuit Breaker + Token Bucket** y **Clean Architecture**.

---

## 📑 Tabla de Contenidos

- [🎯 Motivación Técnica & "¿Por qué Qwik 2 Resumable?"](#-motivación-técnica--por-qué-qwik-2-resumable)
- [📊 Tabla Comparativa de Trade-Offs](#-tabla-comparativa-de-trade-offs)
- [📐 Arquitectura & Diagramas Mermaid](#-arquitectura--diagramas-mermaid)
  - [1. Clean Architecture & Frontera Resumible de Qwik 2](#1-clean-architecture--frontera-resumible-de-qwik-2)
  - [2. Secuencia: Zero-Hydration Boot, Optimistic UI, Guardrail Rollback & Replay](#2-secuencia-zero-hydration-boot-optimistic-ui-guardrail-rollback--replay)
- [🔬 Deep-Dive: ¿Cómo se Hizo y Cómo Funciona por Dentro?](#-deep-dive-cómo-se-hizo-y-cómo-funciona-por-dentro)
- [📂 Estructura del Código](#-estructura-del-código)
- [🚀 Guía de Inicio Rápido (Paso a Paso)](#-guía-de-inicio-rápido-paso-a-paso)
- [🧪 Estrategia de Pruebas & Calidad](#-estrategia-de-pruebas--calidad)
- [👤 Autor y Contacto](#-autor-y-contacto)

---

## 🎯 Motivación Técnica & "¿Por qué Qwik 2 Resumable?"

Los co-pilotos y consolas de agentes de IA modernos suelen sufrir **tres cuellos de botella estructurales** en producción:

1. **El impuesto de la hidratación (_Hydration Tax_)**: En frameworks basados en hidratación tradicional (React/Next SSR clásico, Vue/Nuxt), el navegador recibe HTML SSR y debe descargar, parsear y re-ejecutar el árbol completo de componentes y listeners JS antes de que el usuario pueda escribir un comando. En dispositivos modestos o redes lentas, esto introduce cientos de milisegundos de _Total Blocking Time (TBT)_.
2. **Latencia percibida y estados rotos en streaming**: Esperar el roundtrip completo del servidor WebSocket antes de mostrar el comando hace que el co-piloto se sienta lento; pero implementar UI optimista sin una máquina de estados pura provoca comandos fantasma, tokens duplicados tras reconexiones o estado inconsistente cuando falla la red.
3. **Inyección de prompts y ráfagas sin compuertas deterministas**: Exponer un flujo de agentes por WebSocket sin validación contractual, límite de tasa (_rate limiting_) ni detector de anomalías permite payloads abusivos, _prompt injection_ y agotamiento de recursos.

**`qwik2-resumable-streaming-copilot`** resuelve estos tres problemas combinando:

- **Qwik 2 Resumability (`O(0)` JS inicial)**: El servidor SSR serializa el estado inicial (`routeLoader$`) y los límites de eventos (`QRL`) directamente en el HTML (`q:container`). El navegador **no hidrata nada al cargar**; los chunks de JS (`submitPrompt$`, `switchTransport$`, adaptador WebSocket) solo se descargan e instancian cuando el usuario interactúa.
- **UI Optimista con Rollback Determinista**: Cada comando se inserta en `0 ms` como `optimistic_pending` mediante un reducer puro (`OptimisticCommandReducer`), avanza a `streaming` / `verified` con deduplicación por `serverSeq`, o revierte atómicamente a `rolled_back` si falla un guardrail o cae el transporte.
- **Protocolo WebSocket Bidireccional con Zod + Resiliencia**: Frames tipados (`cmd.submit`, `cmd.cancel`, `stream.replay`, `stream.ack`, `stream.tool`, `stream.token`, `stream.rollback`, `heartbeat.ping/pong`), protegidos por `GuardrailPolicy` (reglas + entropía de Shannon), `TokenBucketLimiter` y `CircuitBreaker`.

---

## 📊 Tabla Comparativa de Trade-Offs

| Dimensión Arquitectónica          | SSR con Hidratación (React/Next)                | SPA Cliente + WebSocket                      | **Qwik 2 Resumable + Clean Architecture (Este Proyecto)**             |
| :-------------------------------- | :---------------------------------------------- | :------------------------------------------- | :-------------------------------------------------------------------- |
| **JS ejecutado al arranque**      | `O(n)` proporcional al árbol de componentes     | Bundle completo antes del primer render útil | **`O(0)` — Cero hidratación inicial (`0.0 KB` ejecutados al cargar)** |
| **Time to Interactive (TTI)**     | Bloqueado por re-ejecución de listeners         | Bloqueado por descarga y parseo del bundle   | **Instantáneo: listeners serializados como QRL en DOM**               |
| **Gestión de Streaming WS**       | Requiere `'use client'` + re-hidratación previa | Acoplada al ciclo de vida global de la SPA   | **Lazy-bound via `noSerialize()` solo al despachar comandos**         |
| **Consistencia Optimistic UI**    | Manual por hook o librería de caché             | Propensa a duplicados en reconexión          | **Reducer puro + `serverSeq` monotónico + rollback atómico**          |
| **Curva de Adopción / Trade-Off** | Ecosistema masivo, pero costo de hidratación    | Simple mentalmente, peor SEO/TTFB            | **Requiere disciplina de serialización (`$`, `QRL`, `noSerialize`)**  |

---

## 📐 Arquitectura & Diagramas Mermaid

### 1. Clean Architecture & Frontera Resumible de Qwik 2

```mermaid
flowchart TD
    subgraph Presentation ["Presentation Layer — Qwik 2 Resumable UI (src/routes & src/components)"]
        Route["routes/index.tsx<br/>(SSR routeLoader$ · Zero-Hydration Boot)"]
        Workbench["CopilotWorkbench.tsx<br/>(useStore serializable · QRL $ handlers · noSerialize runtime)"]
        HUD["ResumabilityHud.tsx & CommandTimeline.tsx<br/>(TTFT · tok/s · Optimistic Status · Tool Traces)"]
    end

    subgraph Application ["Application Layer — Use Cases (src/application)"]
        SubmitUC["SubmitOptimisticCommandUseCase<br/>(0ms Optimistic Commit + Guardrail + Rollback)"]
        ReplayUC["ReplayStreamSessionUseCase<br/>(Reconnect Recovery desde lastAckedSeq)"]
        SnapshotUC["ExportResumableSnapshotUseCase<br/>(Exportación serializable qwik2-resumable-v1)"]
    end

    subgraph Domain ["Domain Layer — Pure TypeScript (src/domain · Zero Framework Deps)"]
        Entities["CopilotSession · CopilotCommand · ResumableSnapshot"]
        Reducer["OptimisticCommandReducer<br/>(FSM Pura · Idempotencia · Deduplicación serverSeq)"]
        Guardrail["GuardrailPolicy<br/>(Regex Injection + Shannon Entropy H(X))"]
        Planner["AgentStreamPlanner<br/>(4 Etapas: INTENT -> CONTEXT -> SYNTH -> VERIFY)"]
        Ports["<<interface>> ICopilotTransport<br/><<interface>> ICopilotRepository"]
    end

    subgraph Infrastructure ["Infrastructure Layer — Adapters, WS Server & Resilience (src/infrastructure)"]
        Protocol["CopilotWebSocketProtocol<br/>(Zod Discriminated Unions)"]
        WsTransport["WebSocketCopilotTransport<br/>(Browser/Node WS + CircuitBreaker)"]
        SimTransport["SimulatedResumableTransport<br/>(Local Deterministic Stream + Fault Injection)"]
        WsServer["copilotWsServer.ts<br/>(Node ws Server + TokenBucket + Replay Buffer)"]
        Resilience["CircuitBreaker · TokenBucketLimiter · InMemoryCopilotRepository"]
    end

    Route --> Workbench
    Workbench --> HUD
    Workbench --> SubmitUC
    Workbench --> ReplayUC
    Workbench --> SnapshotUC
    SubmitUC --> Guardrail
    SubmitUC --> Reducer
    SubmitUC --> Ports
    ReplayUC --> Ports
    SnapshotUC --> Ports
    WsTransport -.implements.-> Ports
    SimTransport -.implements.-> Ports
    WsTransport --> Protocol
    WsTransport --> Resilience
    WsServer --> Protocol
    WsServer --> Guardrail
    WsServer --> Planner
    WsServer --> Resilience
```

**Explicación por bloques:**

- **Presentation (`src/routes`, `src/components`)**: Renderiza HTML completo en SSR con `routeLoader$` y mantiene únicamente estado JSON-serializable dentro de `useStore`. Los controladores imperativos (`WebSocketCopilotTransport`, casos de uso) se encapsulan en `noSerialize()` bajo demanda al primer evento `$`.
- **Application (`src/application`)**: Orquesta el envío optimista, la verificación de _rate-limit_ y _guardrails_, la recuperación ante caídas de red (`ReplayStreamSessionUseCase`) y la exportación de snapshots resumibles.
- **Domain (`src/domain`)**: Núcleo 100% agnóstico de Qwik, Vite o Node. Contiene la máquina de estados optimista, las políticas de seguridad con entropía de Shannon y el planificador multi-etapa de herramientas del agente.
- **Infrastructure (`src/infrastructure`)**: Implementa los puertos del dominio con un servidor WebSocket real (`ws`), un cliente resiliente con `CircuitBreaker`, un transporte local determinista para modo _offline_/demo y validación contractual con `Zod`.

---

### 2. Secuencia: Zero-Hydration Boot, Optimistic UI, Guardrail Rollback & Replay

```mermaid
sequenceDiagram
    autonumber
    actor User as Usuario
    participant QwikSSR as Qwik 2 SSR / DOM
    participant QRL as Lazy QRL Runtime
    participant UseCase as SubmitOptimisticCommandUseCase
    participant Guard as GuardrailPolicy & TokenBucket
    participant WS as WebSocket / Server (ws)

    QwikSSR-->>User: HTML SSR + q:container state (0.0 KB JS hidratado)
    User->>QwikSSR: Escribe comando y pulsa Dispatch
    QwikSSR->>QRL: Descarga e invoca submitPrompt$ bajo demanda
    QRL->>UseCase: execute(session, commandId, prompt)
    UseCase-->>QRL: Commit inmediato: status = "optimistic_pending" (0ms)
    UseCase->>Guard: tryConsume() + evaluate(prompt)

    alt Guardrail / Rate Limit / Fault Injection falla
        Guard-->>UseCase: Rejected (GUARDRAIL_BLOCKED / RATE_LIMITED)
        UseCase-->>QRL: applyOptimisticRollback() -> status = "rolled_back"
    else Validación OK
        UseCase->>WS: cmd.submit { commandId, prompt }
        WS-->>QRL: stream.ack { serverSeq: N }
        WS-->>QRL: stream.tool { stage: INTENT_PARSER..SAFETY_VERIFIER }
        WS-->>QRL: stream.token { tokenDelta, serverSeq } (dedup si seq <= lastAckedSeq)
        WS-->>QRL: stream.complete { serverSeq } -> status = "verified"
    end

    Note over User,WS: Si cae el WebSocket, ReplayStreamSessionUseCase envía stream.replay(lastAckedSeq)
```

---

## 🔬 Deep-Dive: ¿Cómo se Hizo y Cómo Funciona por Dentro?

### 1. Cero Hidratación y Frontera `noSerialize` en Qwik 2

En `src/routes/index.tsx`, `routeLoader$` genera la sesión semilla en el servidor durante el SSR. `CopilotWorkbench.tsx` recibe un objeto plano serializable (`CopilotSessionState`) y **no instancia ningún WebSocket ni caso de uso hasta que el usuario interactúa**:

```ts
// src/components/CopilotWorkbench.tsx
const runtimeRef = useSignal<NoSerialize<RuntimeControllers> | undefined>(
  undefined,
);

// Esta QRL ($) se descarga e instancia SOLO cuando el usuario envía un comando o cambia transporte
const ensureRuntime$ = $((mode: TransportMode): RuntimeControllers => {
  if (runtimeRef.value) return runtimeRef.value;

  const transport: ICopilotTransport =
    mode === "websocket"
      ? new WebSocketCopilotTransport({ url: wsUrl })
      : new SimulatedResumableTransport({ tokenIntervalMs: 22 });

  // noSerialize evita que Qwik intente serializar sockets activos o closures en el DOM
  runtimeRef.value = noSerialize(controllers);
  return controllers;
});
```

### 2. Optimistic UI + Deduplicación Monotónica (`OptimisticCommandReducer.ts`)

Cuando el usuario envía un prompt, `applyOptimisticSubmit` lo agrega inmediatamente como `optimistic_pending`. Cuando llegan frames por WebSocket (o tras un `stream.replay` por reconexión), el reducer descarta automáticamente cualquier frame con `serverSeq <= state.metrics.lastAckedSeq`:

```ts
// src/domain/services/OptimisticCommandReducer.ts
export function applyStreamTokenChunk(
  state: CopilotSessionState,
  params: {
    commandId: string;
    tokenDelta: string;
    serverSeq: number;
    now: number;
  },
): CopilotSessionState {
  // Garantiza idempotencia en reconexiones/replays de WebSocket
  if (params.serverSeq <= state.metrics.lastAckedSeq) {
    return state;
  }
  // ...acumula delta, registra firstTokenAt (TTFT) y actualiza lastAckedSeq
}
```

### 3. Defensa Determinista contra Prompt Injection (`GuardrailPolicy.ts`)

Antes de enviar cualquier prompt al transporte o al servidor WebSocket, `GuardrailPolicy` aplica dos capas sin llamadas externas ni latencia de red:

1. **Patrones de inyección y comandos destructivos** (`ignore previous instructions`, `rm -rf /`, `curl ... | bash`, `<script>`, `DROP TABLE`).
2. **Detector de entropía de Shannon $H(X)$**: calcula bits de entropía por carácter (`computeShannonEntropy`); si supera `4.85 bits/char` en payloads $\ge 48$ caracteres con alta densidad de símbolos no alfanuméricos, bloquea el payload ofuscado y dispara rollback automático.

### 4. Resiliencia: `CircuitBreaker`, `TokenBucketLimiter` & Protocolo `Zod`

- `TokenBucketLimiter`: controla ráfagas de comandos tanto en cliente como por conexión en `copilotWsServer.ts`.
- `CircuitBreaker`: máquina de 3 estados (`CLOSED → OPEN → HALF_OPEN → CLOSED`) que aísla el transporte si se acumulan 3 fallos consecutivos.
- `CopilotWebSocketProtocol`: contratos con `z.discriminatedUnion("type", [...])` tanto para frames de cliente (`cmd.submit`, `cmd.cancel`, `stream.replay`, `heartbeat.ping`) como de servidor (`stream.ack`, `stream.tool`, `stream.token`, `stream.complete`, `stream.rollback`, `heartbeat.pong`).

---

## 📂 Estructura del Código

```text
qwik2-resumable-streaming-copilot/
├── .github/
│   ├── PULL_REQUEST_TEMPLATE.md          # Checklist estándar de PR
│   └── workflows/ci.yml                  # CI: lint, typecheck, Vitest coverage, Qwik build & Docker
├── public/
│   ├── favicon.svg
│   └── manifest.json
├── src/
│   ├── domain/                           # Núcleo puro (0 dependencias externas)
│   │   ├── entities/CopilotSession.ts    # Entidades, estados, métricas y snapshot resumible
│   │   ├── ports/
│   │   │   ├── ICopilotRepository.ts     # Puerto de persistencia y auditoría
│   │   │   └── ICopilotTransport.ts      # Puerto bidireccional de streaming
│   │   └── services/
│   │       ├── AgentStreamPlanner.ts     # Planificador 4-etapas (Intent -> Context -> Synth -> Verify)
│   │       ├── GuardrailPolicy.ts        # Reglas anti-inyección + entropía de Shannon H(X)
│   │       └── OptimisticCommandReducer.ts # FSM optimista pura, métricas TTFT y rollback
│   ├── application/
│   │   └── usecases/
│   │       ├── ExportResumableSnapshotUseCase.ts
│   │       ├── ReplayStreamSessionUseCase.ts
│   │       └── SubmitOptimisticCommandUseCase.ts
│   ├── infrastructure/
│   │   ├── repository/InMemoryCopilotRepository.ts
│   │   ├── resilience/
│   │   │   ├── CircuitBreaker.ts         # 3-state breaker (CLOSED / OPEN / HALF_OPEN)
│   │   │   └── TokenBucketLimiter.ts     # Limitador determinista por ráfagas
│   │   ├── server/copilotWsServer.ts     # Servidor WebSocket Node real (ws + Zod + replay buffer)
│   │   └── ws/
│   │       ├── CopilotWebSocketProtocol.ts # Esquemas Zod cliente/servidor
│   │       ├── SimulatedResumableTransport.ts # Modo local determinista + fault injection
│   │       └── WebSocketCopilotTransport.ts   # Adaptador WebSocket bidireccional
│   ├── components/
│   │   ├── CommandTimeline.tsx           # Timeline reactivo con traces y banners de rollback
│   │   ├── CopilotWorkbench.tsx          # Consola interactiva resumible ($ QRL + noSerialize)
│   │   └── ResumabilityHud.tsx           # HUD de telemetría (0.0 KB hidratación, TTFT, tok/s)
│   ├── routes/index.tsx                  # Ruta SSR con routeLoader$
│   ├── entry.preview.tsx                 # Adapter Node preview de Qwik Router
│   ├── entry.ssr.tsx                     # Renderizador SSR de Qwik 2
│   ├── global.css                        # Tema oscuro developer-console
│   └── root.tsx                          # Shell raíz de Qwik 2
├── tests/
│   ├── application/submitOptimisticCommand.test.ts
│   ├── domain/guardrailPolicy.test.ts
│   ├── domain/optimisticReducer.test.ts
│   └── infrastructure/
│       ├── protocolAndServer.test.ts     # Integración E2E con servidor WebSocket real (`ws`)
│       └── resilience.test.ts
├── Dockerfile                            # Build multi-stage Node 22 Alpine
├── eslint.config.js                      # ESLint + eslint-plugin-qwik (reglas de resumibilidad)
├── package.json
├── tsconfig.json                         # TypeScript 5.9 estricto
├── vite.config.ts                        # qwikRouter() + qwikVite()
└── vitest.config.ts                      # Vitest + @vitest/coverage-v8 con umbrales
```

---

## 🚀 Guía de Inicio Rápido (Paso a Paso)

### Prerrequisitos

- **Node.js** `>= 20.3` (recomendado `22 LTS`)
- **npm** `>= 10`
- _(Opcional)_ **Docker** para construir y validar el contenedor de producción

### 1. Clonar e instalar dependencias

```bash
git clone git@github.com:davhernandezgo/qwik2-resumable-streaming-copilot.git
cd qwik2-resumable-streaming-copilot
cp .env.example .env
npm install
```

### 2. Ejecutar el servidor WebSocket Co-Pilot y la UI Qwik 2 en desarrollo

En una terminal, levanta el servidor WebSocket real (`ws://localhost:8787`):

```bash
npm run ws:server
```

En otra terminal, inicia Qwik 2 en modo SSR + Vite:

```bash
npm run dev
```

Abre `http://localhost:5173`. Desde la UI puedes alternar entre **Local Resumable Stream** y **Live WebSocket (`ws://localhost:8787`)**, activar **Fault Injection** para simular caídas de red y probar el chip **Test Guardrail Rollback** para observar el rollback determinista en acción.

### 3. Verificación de calidad, tests y build de producción

```bash
# Lint (incluyendo reglas de resumibilidad de Qwik 2) + TypeScript estricto
npm run lint
npm run typecheck

# Suite de pruebas unitarias e integración E2E con cobertura
npm run test:coverage

# Build de producción (cliente optimizado por Qwik Optimizer + bundle SSR)
npm run build
```

### 4. Variables de entorno (`.env.example`)

```dotenv
COPILOT_WS_PORT=8787
PUBLIC_COPILOT_WS_URL=ws://localhost:8787
COPILOT_RATE_LIMIT_RPS=5
COPILOT_RATE_LIMIT_BURST=10
```

### 5. Ejecución con Docker

```bash
docker build -t qwik2-resumable-streaming-copilot .
docker run -p 4173:4173 -p 8787:8787 qwik2-resumable-streaming-copilot
```

---

## 🧪 Estrategia de Pruebas & Calidad

La suite de **Vitest** (`vitest.config.ts`) verifica cada capa de la arquitectura con reporte de cobertura `v8` y umbrales mínimos configurados (`lines >= 80%`, `functions >= 80%`, `branches >= 75%`):

- **Dominio (`tests/domain/`)**:
  - `guardrailPolicy.test.ts`: prompts válidos, payloads vacíos, exceso de longitud (`>1200`), patrones de _prompt injection_ / XSS y payloads ofuscados de alta entropía de Shannon (`> 4.85 bits/char`).
  - `optimisticReducer.test.ts`: ciclo `optimistic_pending → streaming → verified`, idempotencia ante envíos duplicados, descarte de frames fuera de orden (`serverSeq <= lastAckedSeq`), cálculo de `TTFT` y rollback determinista preservando contadores previos.
- **Aplicación (`tests/application/`)**:
  - `submitOptimisticCommand.test.ts`: flujo optimista completo, rollback ante bloqueo de guardrail, inyección de fallos de red (`simulateDrop`), agotamiento del `TokenBucketLimiter`, exportación de `ResumableSnapshot` y recuperación de secuencia vía `ReplayStreamSessionUseCase`.
- **Infraestructura e Integración E2E (`tests/infrastructure/`)**:
  - `resilience.test.ts`: transiciones completas de `CircuitBreaker` (`CLOSED → OPEN → HALF_OPEN → CLOSED`) y recarga determinista de `TokenBucketLimiter`.
  - `protocolAndServer.test.ts`: serialización/validación Zod de frames y **prueba E2E real levantando `startCopilotWsServer` sobre un puerto efímero y conectando `WebSocketCopilotTransport`** para verificar streaming de `ack`, `tool`, `token`, `complete` y `stream.rollback` ante inyección de prompts.

---

## 👤 Autor y Contacto

**David E. Hernandez G.** — Senior Backend & Distributed Systems Engineer

- **GitHub**: [@davhernandezgo](https://github.com/davhernandezgo)
- **LinkedIn**: [linkedin.com/in/davhernandezgo](https://www.linkedin.com/in/davhernandezgo/)
- **Email**: `sordost2001@gmail.com`

---

<sub>Proyecto desarrollado como parte del laboratorio semanal **Weekly Deep Tech & AI Lab (Week 6)** bajo licencia [MIT](LICENSE).</sub>
