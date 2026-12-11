import { Hono } from 'hono';
import type { AuthVariables } from '@/middleware/authMiddleware';
import { corsMiddleware } from '@/middleware/corsMiddleware';
import { rateLimitMiddleware } from '@/middleware/rateLimitMiddleware';
import { registerAdminRoutes } from '@/routes/adminRoutes';
import { registerCustomerRoutes } from '@/routes/customerRoutes';
import { registerPublicRoutes } from '@/routes/publicRoutes';
import type { JwkLoader } from '@/security/firebaseTokenVerifier';
import { SlidingWindowRateLimiter } from '@/security/rateLimiter';
import { GasHmacDriveProvider } from '@/services/driveBridge';
import { FirestoreRestStore } from '@/services/firestoreRest';
import type { DriveStorageProvider, Env, FirestoreStore } from '@/types';
import { formatErrorResponse } from '@/utils/errors';

export interface WorkerAppDependencies {
  getStore?: (env: Env) => FirestoreStore;
  getDrive?: (env: Env) => DriveStorageProvider;
  jwkLoader?: JwkLoader;
  rateLimiter?: SlidingWindowRateLimiter;
}

const defaultLimiter = new SlidingWindowRateLimiter();

export function createWorkerApp(deps: WorkerAppDependencies = {}) {
  const app = new Hono<{ Bindings: Env; Variables: AuthVariables }>();
  const getStore = deps.getStore ?? ((env) => new FirestoreRestStore(env));
  const getDrive = deps.getDrive ?? ((env) => new GasHmacDriveProvider(env));
  const limiter = deps.rateLimiter ?? defaultLimiter;

  app.onError((err, c) => {
    const formatted = formatErrorResponse(err);
    return c.json(formatted.body, formatted.status as 400);
  });

  app.notFound((c) => {
    return c.json(
      {
        ok: false,
        error: { code: 'NOT_FOUND', messageAr: 'المسار المطلوب غير موجود.' },
      },
      404,
    );
  });

  app.use('/api/*', corsMiddleware());
  app.use('/api/v1/*', rateLimitMiddleware(limiter, 'api-v1'));

  registerPublicRoutes(app, { getStore, getDrive });
  registerCustomerRoutes(app, { getStore, getDrive, jwkLoader: deps.jwkLoader });
  registerAdminRoutes(app, { getStore, getDrive, jwkLoader: deps.jwkLoader });

  return app;
}
