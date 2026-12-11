import { Hono } from 'hono';
import type { AuthVariables } from '@/middleware/authMiddleware';
import type { DriveStorageProvider, Env, FirestoreStore } from '@/types';
import { ApiError } from '@/utils/errors';
import { newsletterSchema } from '@/validation/schemas';

export function registerPublicRoutes(
  app: Hono<{ Bindings: Env; Variables: AuthVariables }>,
  deps: {
    getStore: (env: Env) => FirestoreStore;
    getDrive: (env: Env) => DriveStorageProvider;
  },
) {
  app.get('/api/v1/health', (c) => {
    return c.json({
      ok: true,
      service: 'apex-workers-api',
      projectId: c.env.FIREBASE_PROJECT_ID || 'apex-610b7',
      serviceAccountConfigured: Boolean(
        c.env.FIREBASE_CLIENT_EMAIL?.trim() && c.env.FIREBASE_PRIVATE_KEY?.trim(),
      ),
      driveBridgeConfigured: Boolean(
        c.env.GAS_WEBAPP_URL?.trim() && c.env.GAS_SHARED_SECRET?.trim(),
      ),
      timestamp: new Date().toISOString(),
    });
  });

  app.post('/api/v1/newsletter/subscribe', async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = newsletterSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiError(400, 'INVALID_EMAIL', 'يرجى إدخال بريد إلكتروني صحيح.');
    }

    const emailLower = parsed.data.email.toLowerCase();
    const docId = emailLower.replace(/[^a-z0-9._-]/g, '_');
    const store = deps.getStore(c.env);
    await store.commit([
      {
        type: 'set',
        collection: 'newsletter_subscribers',
        id: docId,
        data: {
          email: emailLower,
          subscribedAt: new Date().toISOString(),
          isActive: true,
        },
      },
    ]);

    return c.json({
      ok: true,
      messageAr: 'تم اشتراكك في القائمة البريدية لـ APEX بنجاح.',
    });
  });

  /**
   * Public edge-cached media proxy for product and banner images stored in Google Drive.
   * Rejects arbitrary paths; relies on Cloudflare Cache API to protect free-tier GAS quota.
   */
  app.get('/api/v1/media/:fileId', async (c) => {
    const fileId = (c.req.param('fileId') || '').trim();
    if (!/^[a-zA-Z0-9_-]{8,140}$/.test(fileId)) {
      throw new ApiError(400, 'INVALID_FILE_ID', 'معرف الملف غير صالح.');
    }

    const cfCaches =
      typeof caches !== 'undefined' ? (caches as CacheStorage & { default?: Cache }) : null;
    const cache = cfCaches?.default ?? null;
    const cacheKey = new Request(c.req.url, { method: 'GET' });
    if (cache) {
      const cached = await cache.match(cacheKey);
      if (cached) return cached;
    }

    const drive = deps.getDrive(c.env);
    const media = await drive.fetchPublicMedia(fileId);

    const response = new Response(media.bytes, {
      status: 200,
      headers: {
        'Content-Type': media.mimeType,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    });

    if (cache && c.executionCtx) {
      c.executionCtx.waitUntil(cache.put(cacheKey, response.clone()));
    }

    return response;
  });
}
