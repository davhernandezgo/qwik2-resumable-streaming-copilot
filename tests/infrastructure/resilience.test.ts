import { describe, expect, it } from "vitest";
import { CircuitBreaker } from "../../src/infrastructure/resilience/CircuitBreaker";
import { TokenBucketLimiter } from "../../src/infrastructure/resilience/TokenBucketLimiter";

describe("Resilience Primitives", () => {
  it("transitions CircuitBreaker CLOSED -> OPEN -> HALF_OPEN -> CLOSED", async () => {
    let clock = 1000;
    const breaker = new CircuitBreaker({
      failureThreshold: 2,
      cooldownMs: 500,
      now: () => clock,
    });

    expect(breaker.getState()).toBe("CLOSED");

    await expect(
      breaker.execute(async () => {
        throw new Error("drop-1");
      }),
    ).rejects.toThrow("drop-1");
    expect(breaker.getState()).toBe("CLOSED");

    await expect(
      breaker.execute(async () => {
        throw new Error("drop-2");
      }),
    ).rejects.toThrow("drop-2");
    expect(breaker.getState()).toBe("OPEN");

    await expect(breaker.execute(async () => "ok")).rejects.toThrow(
      "CircuitBreaker is OPEN",
    );

    clock += 600;
    expect(breaker.getState()).toBe("HALF_OPEN");

    const recovered = await breaker.execute(async () => "recovered");
    expect(recovered).toBe("recovered");
    expect(breaker.getState()).toBe("CLOSED");

    breaker.recordFailure();
    breaker.recordFailure();
    expect(breaker.getState()).toBe("OPEN");
    breaker.recordSuccess();
    expect(breaker.getState()).toBe("CLOSED");
  });

  it("enforces TokenBucketLimiter capacity and deterministic refill", () => {
    let clock = 0;
    const limiter = new TokenBucketLimiter({
      capacity: 2,
      refillPerSecond: 1,
      now: () => clock,
    });

    expect(limiter.tryConsume(1)).toBe(true);
    expect(limiter.tryConsume(1)).toBe(true);
    expect(limiter.tryConsume(1)).toBe(false);

    clock += 1000;
    expect(limiter.getAvailableTokens()).toBe(1);
    expect(limiter.tryConsume(1)).toBe(true);
    expect(limiter.tryConsume(1)).toBe(false);
  });
});
