export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

interface BucketEntry {
  count: number;
  resetAtMs: number;
}

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, BucketEntry>();

  check(
    key: string,
    maxRequests: number,
    windowSeconds: number,
    nowMs: number = Date.now(),
  ): RateLimitResult {
    const windowMs = Math.max(1, windowSeconds) * 1000;

    if (this.buckets.size > 5000) {
      for (const [k, entry] of this.buckets.entries()) {
        if (entry.resetAtMs <= nowMs) {
          this.buckets.delete(k);
        }
      }
    }

    const current = this.buckets.get(key);
    if (!current || current.resetAtMs <= nowMs) {
      this.buckets.set(key, { count: 1, resetAtMs: nowMs + windowMs });
      return {
        allowed: true,
        remaining: Math.max(0, maxRequests - 1),
        retryAfterSec: windowSeconds,
      };
    }

    if (current.count >= maxRequests) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec: Math.max(1, Math.ceil((current.resetAtMs - nowMs) / 1000)),
      };
    }

    current.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - current.count),
      retryAfterSec: Math.max(1, Math.ceil((current.resetAtMs - nowMs) / 1000)),
    };
  }
}
