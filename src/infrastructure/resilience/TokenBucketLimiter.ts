import type { RateLimiterPort } from "../../application/usecases/SubmitOptimisticCommandUseCase";

export interface TokenBucketOptions {
  readonly capacity: number;
  readonly refillPerSecond: number;
  readonly now?: () => number;
}

/**
 * Deterministic Token-Bucket Rate Limiter for Co-Pilot command bursts.
 */
export class TokenBucketLimiter implements RateLimiterPort {
  private tokens: number;
  private lastRefillAt: number;
  private readonly now: () => number;

  constructor(private readonly options: TokenBucketOptions) {
    this.now = options.now ?? (() => Date.now());
    this.tokens = options.capacity;
    this.lastRefillAt = this.now();
  }

  public tryConsume(cost = 1): boolean {
    this.refill();
    if (this.tokens < cost) {
      return false;
    }
    this.tokens -= cost;
    return true;
  }

  public getAvailableTokens(): number {
    this.refill();
    return Number(this.tokens.toFixed(2));
  }

  private refill(): void {
    const current = this.now();
    const elapsedSec = Math.max(0, (current - this.lastRefillAt) / 1000);
    if (elapsedSec <= 0) return;

    const replenished = elapsedSec * this.options.refillPerSecond;
    this.tokens = Math.min(this.options.capacity, this.tokens + replenished);
    this.lastRefillAt = current;
  }
}
