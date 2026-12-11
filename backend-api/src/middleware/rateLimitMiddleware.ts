import type { MiddlewareHandler } from 'hono';
import type { SlidingWindowRateLimiter } from '@/security/rateLimiter';
import type { Env } from '@/types';
import { ApiError } from '@/utils/errors';

export function rateLimitMiddleware(
  limiter: SlidingWindowRateLimiter,
  bucketName = 'global',
  overrideMax?: number,
): MiddlewareHandler<{ Bindings: Env }> {
  return async (c, next) => {
    const ip =
      c.req.header('cf-connecting-ip') ||
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ||
      'local-client';

    const maxRequests = overrideMax ?? Math.max(5, Number(c.env.RATE_LIMIT_MAX_REQUESTS || 60));
    const windowSeconds = Math.max(10, Number(c.env.RATE_LIMIT_WINDOW_SECONDS || 60));

    const check = limiter.check(`${bucketName}:${ip}`, maxRequests, windowSeconds);
    c.header('X-RateLimit-Remaining', String(check.remaining));

    if (!check.allowed) {
      c.header('Retry-After', String(check.retryAfterSec));
      throw new ApiError(
        429,
        'RATE_LIMIT_EXCEEDED',
        'تم تجاوز الحد المسموح من الطلبات مؤقتاً. يرجى الانتظار قليلاً ثم المحاولة.',
      );
    }

    await next();
  };
}
