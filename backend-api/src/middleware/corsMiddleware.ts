import { cors } from 'hono/cors';
import type { MiddlewareHandler } from 'hono';
import type { Env } from '@/types';

export function corsMiddleware(): MiddlewareHandler<{ Bindings: Env }> {
  return async (c, next) => {
    const rawOrigins =
      c.env.ALLOWED_ORIGINS ||
      'http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174';
    const allowList = rawOrigins
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const handler = cors({
      origin: (origin) => {
        if (!origin) return allowList[0] ?? '*';
        return allowList.includes(origin) ? origin : '';
      },
      allowHeaders: ['Content-Type', 'Authorization', 'X-Idempotency-Key'],
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      maxAge: 86400,
    });

    return handler(c, next);
  };
}
