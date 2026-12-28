import type { CopilotSessionState } from "../../domain/entities/CopilotSession";
import type { ICopilotRepository } from "../../domain/ports/ICopilotRepository";
import type {
  ICopilotTransport,
  SubmitTransportOptions,
} from "../../domain/ports/ICopilotTransport";
import { GuardrailPolicy } from "../../domain/services/GuardrailPolicy";
import {
  applyOptimisticRollback,
  applyOptimisticSubmit,
  applyTransportStatus,
} from "../../domain/services/OptimisticCommandReducer";

export interface RateLimiterPort {
  tryConsume(tokens?: number): boolean;
}

export interface SubmitOptimisticCommandResult {
  readonly optimisticState: CopilotSessionState;
  readonly acceptedByLocalGate: boolean;
  readonly rollbackReason?: string;
}

/**
 * Orchestrates 0ms Optimistic UI insertion, deterministic Guardrail & Rate-Limit checks,
 * transport dispatch, and automatic rollback when invariants fail.
 */
export class SubmitOptimisticCommandUseCase {
  private readonly guardrail = new GuardrailPolicy();

  constructor(
    private readonly transport: ICopilotTransport,
    private readonly repository: ICopilotRepository,
    private readonly rateLimiter: RateLimiterPort,
  ) {}

  public async execute(
    currentState: CopilotSessionState,
    params: {
      readonly commandId: string;
      readonly prompt: string;
      readonly now?: number;
      readonly transportOptions?: SubmitTransportOptions;
    },
  ): Promise<SubmitOptimisticCommandResult> {
    const now = params.now ?? Date.now();

    // 1. Immediate Optimistic UI commit (0ms perceived latency)
    const optimisticState = applyOptimisticSubmit(currentState, {
      id: params.commandId,
      prompt: params.prompt,
      now,
    });

    // 2. Token-bucket rate limit enforcement
    if (!this.rateLimiter.tryConsume(1)) {
      const rolledBack = applyOptimisticRollback(
        optimisticState,
        params.commandId,
        {
          reasonCode: "RATE_LIMITED",
          message:
            "Token bucket exhausted: please wait before dispatching more commands.",
          rolledBackAt: now,
        },
      );
      await this.repository.appendAuditLog({
        id: `audit-${params.commandId}-ratelimit`,
        commandId: params.commandId,
        eventType: "ROLLBACK_RATE_LIMITED",
        detail: "Command rolled back by token-bucket limiter.",
        timestamp: now,
      });
      return {
        optimisticState: rolledBack,
        acceptedByLocalGate: false,
        rollbackReason: "RATE_LIMITED",
      };
    }

    // 3. Guardrail policy check (patterns + Shannon entropy)
    const decision = this.guardrail.evaluate(params.prompt);
    if (!decision.allowed) {
      const rolledBack = applyOptimisticRollback(
        optimisticState,
        params.commandId,
        {
          reasonCode: "GUARDRAIL_BLOCKED",
          message: `${decision.code}: ${decision.reason}`,
          rolledBackAt: now,
        },
      );
      await this.repository.appendAuditLog({
        id: `audit-${params.commandId}-guardrail`,
        commandId: params.commandId,
        eventType: "ROLLBACK_GUARDRAIL",
        detail: decision.reason,
        timestamp: now,
      });
      return {
        optimisticState: rolledBack,
        acceptedByLocalGate: false,
        rollbackReason: decision.reason,
      };
    }

    // 4. Dispatch over WebSocket / simulated resumable transport
    try {
      await this.transport.submitCommand(
        params.commandId,
        params.prompt.trim(),
        params.transportOptions,
      );
      await this.repository.appendAuditLog({
        id: `audit-${params.commandId}-dispatched`,
        commandId: params.commandId,
        eventType: "OPTIMISTIC_DISPATCHED",
        detail: `Dispatched via ${currentState.transportMode} transport.`,
        timestamp: now,
      });
      return {
        optimisticState: applyTransportStatus(
          optimisticState,
          optimisticState.connectionStatus,
          this.transport.getCircuitState(),
        ),
        acceptedByLocalGate: true,
      };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unknown transport failure";
      const reasonCode = message.toLowerCase().includes("circuit")
        ? "CIRCUIT_OPEN"
        : "TRANSPORT_ERROR";

      const rolledBack = applyOptimisticRollback(
        optimisticState,
        params.commandId,
        {
          reasonCode,
          message,
          rolledBackAt: Date.now(),
        },
      );

      await this.repository.appendAuditLog({
        id: `audit-${params.commandId}-transport-err`,
        commandId: params.commandId,
        eventType: "ROLLBACK_TRANSPORT",
        detail: message,
        timestamp: Date.now(),
      });

      return {
        optimisticState: applyTransportStatus(
          rolledBack,
          "disconnected",
          this.transport.getCircuitState(),
        ),
        acceptedByLocalGate: false,
        rollbackReason: message,
      };
    }
  }
}
