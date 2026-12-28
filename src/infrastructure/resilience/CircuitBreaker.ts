import type { CircuitBreakerState } from "../../domain/entities/CopilotSession";

export interface CircuitBreakerOptions {
  readonly failureThreshold: number;
  readonly cooldownMs: number;
  readonly now?: () => number;
}

/**
 * 3-State Circuit Breaker protecting WebSocket & Agent streaming calls.
 * Transitions: CLOSED -> OPEN (on threshold failures) -> HALF_OPEN (after cooldown) -> CLOSED.
 */
export class CircuitBreaker {
  private state: CircuitBreakerState = "CLOSED";
  private failureCount = 0;
  private openedAt = 0;
  private readonly now: () => number;

  constructor(private readonly options: CircuitBreakerOptions) {
    this.now = options.now ?? (() => Date.now());
  }

  public getState(): CircuitBreakerState {
    if (
      this.state === "OPEN" &&
      this.now() - this.openedAt >= this.options.cooldownMs
    ) {
      this.state = "HALF_OPEN";
    }
    return this.state;
  }

  public async execute<T>(operation: () => Promise<T>): Promise<T> {
    const current = this.getState();
    if (current === "OPEN") {
      throw new Error(
        "CircuitBreaker is OPEN: transport temporarily isolated.",
      );
    }

    try {
      const result = await operation();
      this.onSuccess();
      return result;
    } catch (error) {
      this.onFailure();
      throw error;
    }
  }

  public recordSuccess(): void {
    this.onSuccess();
  }

  public recordFailure(): void {
    this.onFailure();
  }

  private onSuccess(): void {
    this.failureCount = 0;
    this.state = "CLOSED";
  }

  private onFailure(): void {
    this.failureCount += 1;
    if (
      this.state === "HALF_OPEN" ||
      this.failureCount >= this.options.failureThreshold
    ) {
      this.state = "OPEN";
      this.openedAt = this.now();
    }
  }
}
