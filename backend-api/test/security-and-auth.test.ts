import { describe, expect, it } from 'vitest';
import { bytesToBase64, createWorkerTestHarness, VALID_JPEG_BYTES } from './helpers/testHarness';

describe('Workers Security, Auth JWT, Image Magic Bytes & Rate Limiting', () => {
  it('responds healthy on GET /api/v1/health without exposing secrets', async () => {
    const { app, env } = await createWorkerTestHarness();
    const res = await app.request('/api/v1/health', { method: 'GET' }, env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; projectId: string };
    expect(body.ok).toBe(true);
    expect(body.projectId).toBe('apex-610b7');
  });

  it('rejects missing, expired, or wrong-audience JWT tokens with 401', async () => {
    const { app, env, signToken } = await createWorkerTestHarness();
    const payload = { lines: [{ kind: 'PRODUCT', refId: 'prod-creatine-oneshot', quantity: 1 }] };

    const missingRes = await app.request(
      '/api/v1/checkout/quote',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      env,
    );
    expect(missingRes.status).toBe(401);

    const expiredToken = await signToken({ exp: Math.floor(Date.now() / 1000) - 600 });
    const expiredRes = await app.request(
      '/api/v1/checkout/quote',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${expiredToken}`,
        },
        body: JSON.stringify(payload),
      },
      env,
    );
    expect(expiredRes.status).toBe(401);

    const wrongAudToken = await signToken({ aud: 'some-other-project' });
    const wrongAudRes = await app.request(
      '/api/v1/checkout/quote',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${wrongAudToken}`,
        },
        body: JSON.stringify(payload),
      },
      env,
    );
    expect(wrongAudRes.status).toBe(401);
  });

  it('blocks unverified email accounts from placing orders (403 EMAIL_NOT_VERIFIED)', async () => {
    const { app, env, signToken } = await createWorkerTestHarness();
    const unverifiedToken = await signToken({ email_verified: false });

    const res = await app.request(
      '/api/v1/orders',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${unverifiedToken}`,
          'X-Idempotency-Key': 'idemp-unverified-001',
        },
        body: JSON.stringify({
          lines: [{ kind: 'PRODUCT', refId: 'prod-creatine-oneshot', quantity: 1 }],
          paymentMethod: 'INSTAPAY',
          targetAccountNumber: '01023008628',
          senderPhone: '01012345678',
          shippingAddress: {
            recipientName: 'عميل غير مفعل',
            phone: '01012345678',
            governorate: 'القاهرة',
            city: 'مدينة نصر',
            streetAddress: '10 شارع الطيران',
          },
          proofBase64: bytesToBase64(VALID_JPEG_BYTES),
        }),
      },
      env,
    );

    expect(res.status).toBe(403);
    const json = (await res.json()) as { error: { code: string } };
    expect(json.error.code).toBe('EMAIL_NOT_VERIFIED');
  });

  it('rejects non-image payloads disguised as payment screenshots via binary magic bytes', async () => {
    const { app, env, signToken } = await createWorkerTestHarness();
    const token = await signToken({ email_verified: true });
    const fakeScriptBytes = new TextEncoder().encode('<html><script>alert(1)</script></html>');

    const res = await app.request(
      '/api/v1/orders',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Idempotency-Key': 'idemp-bad-img-001',
        },
        body: JSON.stringify({
          lines: [{ kind: 'PRODUCT', refId: 'prod-nadure-drops', quantity: 1 }],
          paymentMethod: 'WALLET',
          targetAccountNumber: '01094833047',
          senderPhone: '01012345678',
          shippingAddress: {
            recipientName: 'سارة علي',
            phone: '01012345678',
            governorate: 'الإسكندرية',
            city: 'سموحة',
            streetAddress: '22 شارع فوزي معاذ',
          },
          proofBase64: bytesToBase64(fakeScriptBytes),
          proofFileName: 'fake.jpg',
        }),
      },
      env,
    );

    expect(res.status).toBe(400);
    const json = (await res.json()) as { error: { code: string } };
    expect(json.error.code).toBe('INVALID_IMAGE_FILE');
  });

  it('enforces configurable per-IP rate limiting with 429 RATE_LIMIT_EXCEEDED', async () => {
    const { app, env } = await createWorkerTestHarness({ rateMax: 5, rateWindowSec: 60 });
    for (let i = 0; i < 5; i++) {
      const okRes = await app.request('/api/v1/health', { method: 'GET' }, env);
      expect(okRes.status).toBe(200);
    }
    const blocked = await app.request('/api/v1/health', { method: 'GET' }, env);
    expect(blocked.status).toBe(429);
    const json = (await blocked.json()) as { error: { code: string } };
    expect(json.error.code).toBe('RATE_LIMIT_EXCEEDED');
  });
});
