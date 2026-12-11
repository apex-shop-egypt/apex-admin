import { describe, expect, it } from 'vitest';
import type { PaymentDoc, ProductDoc } from '@/types';
import {
  bytesToBase64,
  createWorkerTestHarness,
  VALID_JPEG_BYTES,
  VALID_PNG_BYTES,
} from './helpers/testHarness';

describe('Workers Authoritative Pricing, Stock Reservation, Payment Rules & Idempotency', () => {
  it('computes trusted server totals for Creatine Bundle + Nadure Drops + APEX10 + 80 EGP shipping', async () => {
    const { app, env, signToken } = await createWorkerTestHarness();
    const token = await signToken();

    const res = await app.request(
      '/api/v1/checkout/quote',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          lines: [
            { kind: 'BUNDLE', refId: 'offer-creatine-bundle', quantity: 1 }, // 600 (saves 200)
            { kind: 'PRODUCT', refId: 'prod-nadure-drops', quantity: 1 }, // 250
          ],
          couponCode: 'APEX10', // 10% of 850 = 85
          // Attacker-supplied fake price fields MUST be ignored completely:
          subtotalEgp: 1,
          totalEgp: 1,
        }),
      },
      env,
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      quote: {
        subtotalEgp: number;
        offerSavingsEgp: number;
        couponDiscountEgp: number;
        shippingFeeEgp: number;
        totalEgp: number;
      };
    };
    expect(json.quote.subtotalEgp).toBe(850);
    expect(json.quote.offerSavingsEgp).toBe(200);
    expect(json.quote.couponDiscountEgp).toBe(85);
    expect(json.quote.shippingFeeEgp).toBe(80);
    expect(json.quote.totalEgp).toBe(845);
  });

  it('rejects INSTAPAY transfers targeting the wallet-only number 01094833047', async () => {
    const { app, env, signToken } = await createWorkerTestHarness();
    const token = await signToken();

    const res = await app.request(
      '/api/v1/orders',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Idempotency-Key': 'idemp-instapay-wallet-only',
        },
        body: JSON.stringify({
          lines: [{ kind: 'PRODUCT', refId: 'prod-creatine-oneshot', quantity: 1 }],
          paymentMethod: 'INSTAPAY',
          targetAccountNumber: '01094833047',
          senderPhone: '01012345678',
          shippingAddress: {
            recipientName: 'أحمد محمود',
            phone: '01012345678',
            governorate: 'الجيزة',
            city: 'الدقي',
            streetAddress: '5 شارع التحرير',
          },
          proofBase64: bytesToBase64(VALID_JPEG_BYTES),
        }),
      },
      env,
    );

    expect(res.status).toBe(400);
    const json = (await res.json()) as { error: { code: string } };
    expect(json.error.code).toBe('INSTAPAY_NOT_SUPPORTED_ON_ACCOUNT');
  });

  it('enforces combined single + bundle stock limits (preventing oversell)', async () => {
    const { app, env, store, signToken } = await createWorkerTestHarness();
    const prodEntry = await store.getDoc<ProductDoc>('products', 'prod-creatine-oneshot');
    // Set stock to 2 units -> ordering 1 single + 1 bundle (total 3 units) MUST fail!
    store.seed('products', 'prod-creatine-oneshot', { ...prodEntry!.data, stockQuantity: 2 });

    const token = await signToken();
    const res = await app.request(
      '/api/v1/orders',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Idempotency-Key': 'idemp-oversell-001',
        },
        body: JSON.stringify({
          lines: [
            { kind: 'PRODUCT', refId: 'prod-creatine-oneshot', quantity: 1 },
            { kind: 'BUNDLE', refId: 'offer-creatine-bundle', quantity: 1 },
          ],
          paymentMethod: 'INSTAPAY',
          targetAccountNumber: '01023008628',
          senderPhone: '01012345678',
          shippingAddress: {
            recipientName: 'طارق علي',
            phone: '01012345678',
            governorate: 'القاهرة',
            city: 'المعادي',
            streetAddress: 'شارع 9',
          },
          proofBase64: bytesToBase64(VALID_PNG_BYTES),
        }),
      },
      env,
    );

    expect(res.status).toBe(409);
    const json = (await res.json()) as { error: { code: string } };
    expect(json.error.code).toBe('OUT_OF_STOCK');
  });

  it('creates PENDING order with isolated Drive proofFileId, reserves stock atomically, and handles idempotent retries safely', async () => {
    const { app, env, store, signToken } = await createWorkerTestHarness();
    const token = await signToken();
    const reqInit = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'X-Idempotency-Key': 'idemp-order-0001',
      },
      body: JSON.stringify({
        lines: [{ kind: 'BUNDLE', refId: 'offer-creatine-bundle', quantity: 1 }], // 2 units reserved
        paymentMethod: 'INSTAPAY',
        targetAccountNumber: '01023008628',
        senderPhone: '٠١٠١٢٣٤٥٦٧٨',
        shippingAddress: {
          recipientName: 'محمد حسن',
          phone: '01012345678',
          governorate: 'القاهرة',
          city: 'مدينة نصر',
          streetAddress: '14 شارع عباس العقاد',
        },
        proofBase64: bytesToBase64(VALID_JPEG_BYTES),
      }),
    };

    const firstRes = await app.request('/api/v1/orders', reqInit, env);
    expect(firstRes.status).toBe(201);
    const firstJson = (await firstRes.json()) as {
      ok: boolean;
      replayed: boolean;
      messageAr: string;
      order: Record<string, unknown> & {
        orderId: string;
        orderNumber: string;
        orderStatus: string;
        paymentId: string;
        senderPhone: string;
        pricing: { totalEgp: number };
      };
    };

    expect(firstJson.replayed).toBe(false);
    expect(firstJson.order.orderStatus).toBe('PENDING');
    expect(firstJson.order.pricing.totalEgp).toBe(680); // 600 + 80
    expect(firstJson.order.senderPhone).toBe('01012345678');
    expect(firstJson.order.orderNumber).toMatch(/^APX-\d{4}-10001$/);
    // Ensure proofFileId NEVER leaks into the customer-readable order document
    expect(firstJson.order).not.toHaveProperty('proofFileId');

    // Check payment doc contains private Drive fileId & stock was reserved (25 -> 23 available, 2 reserved)
    const payDoc = await store.getDoc<PaymentDoc>('payments', firstJson.order.paymentId);
    expect(payDoc?.data.proofFileId).toBeTruthy();
    const prodAfter = await store.getDoc<ProductDoc>('products', 'prod-creatine-oneshot');
    expect(prodAfter?.data.stockQuantity).toBe(23);
    expect(prodAfter?.data.reservedQuantity).toBe(2);

    // Duplicate retry with same X-Idempotency-Key MUST NOT create second order or deduct stock again
    const retryRes = await app.request('/api/v1/orders', reqInit, env);
    expect(retryRes.status).toBe(200);
    const retryJson = (await retryRes.json()) as { replayed: boolean; order: { orderId: string } };
    expect(retryJson.replayed).toBe(true);
    expect(retryJson.order.orderId).toBe(firstJson.order.orderId);

    const prodAfterRetry = await store.getDoc<ProductDoc>('products', 'prod-creatine-oneshot');
    expect(prodAfterRetry?.data.stockQuantity).toBe(23);
    expect(prodAfterRetry?.data.reservedQuantity).toBe(2);
  });

  it('calculates Beni Suef West (30 EGP), Beni Suef East (55 EGP), and rejects Beni Suef without a zone', async () => {
    const { app, env, signToken } = await createWorkerTestHarness();
    const token = await signToken();

    const westRes = await app.request(
      '/api/v1/checkout/quote',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          lines: [{ kind: 'PRODUCT', refId: 'prod-creatine-oneshot', quantity: 1 }],
          governorate: 'بني سويف',
          shippingZone: 'BENI_SUEF_WEST',
        }),
      },
      env,
    );
    expect(westRes.status).toBe(200);
    const westJson = (await westRes.json()) as {
      quote: { shippingFeeEgp: number; totalEgp: number };
    };
    expect(westJson.quote.shippingFeeEgp).toBe(30);
    expect(westJson.quote.totalEgp).toBe(430);

    const eastRes = await app.request(
      '/api/v1/checkout/quote',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          lines: [{ kind: 'PRODUCT', refId: 'prod-creatine-oneshot', quantity: 1 }],
          governorate: 'بني سويف',
          shippingZone: 'BENI_SUEF_EAST',
        }),
      },
      env,
    );
    expect(eastRes.status).toBe(200);
    const eastJson = (await eastRes.json()) as {
      quote: { shippingFeeEgp: number; totalEgp: number };
    };
    expect(eastJson.quote.shippingFeeEgp).toBe(55);
    expect(eastJson.quote.totalEgp).toBe(455);

    const missingZoneRes = await app.request(
      '/api/v1/orders',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Idempotency-Key': 'idemp-bs-missing-zone',
        },
        body: JSON.stringify({
          lines: [{ kind: 'PRODUCT', refId: 'prod-creatine-oneshot', quantity: 1 }],
          paymentMethod: 'COD',
          shippingAddress: {
            recipientName: 'محمد سيد',
            phone: '01012345678',
            governorate: 'بني سويف',
            city: 'بني سويف',
            streetAddress: 'شارع أحمد عرابي',
          },
        }),
      },
      env,
    );
    expect(missingZoneRes.status).toBe(400);
    const missingJson = (await missingZoneRes.json()) as { error: { code: string } };
    expect(missingJson.error.code).toBe('SHIPPING_ZONE_REQUIRED');
  });

  it('creates COD order without screenshot while requiring screenshot for INSTAPAY/WALLET', async () => {
    const { app, env, signToken } = await createWorkerTestHarness();
    const token = await signToken();

    const electronicNoProof = await app.request(
      '/api/v1/orders',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Idempotency-Key': 'idemp-elec-noproof',
        },
        body: JSON.stringify({
          lines: [{ kind: 'PRODUCT', refId: 'prod-nadure-drops', quantity: 1 }],
          paymentMethod: 'INSTAPAY',
          targetAccountNumber: '01023008628',
          senderPhone: '01012345678',
          shippingAddress: {
            recipientName: 'سارة علي',
            phone: '01012345678',
            governorate: 'بني سويف',
            shippingZone: 'BENI_SUEF_WEST',
            city: 'بني سويف غرب',
            streetAddress: 'شارع صلاح سالم',
          },
        }),
      },
      env,
    );
    expect(electronicNoProof.status).toBe(400);
    const noProofJson = (await electronicNoProof.json()) as { error: { code: string } };
    expect(noProofJson.error.code).toBe('PAYMENT_PROOF_REQUIRED');

    const codRes = await app.request(
      '/api/v1/orders',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Idempotency-Key': 'idemp-cod-bs-west',
        },
        body: JSON.stringify({
          lines: [{ kind: 'PRODUCT', refId: 'prod-nadure-drops', quantity: 1 }],
          paymentMethod: 'COD',
          shippingAddress: {
            recipientName: 'سارة علي',
            phone: '01012345678',
            governorate: 'بني سويف',
            shippingZone: 'BENI_SUEF_WEST',
            city: 'بني سويف غرب',
            streetAddress: 'شارع صلاح سالم',
          },
        }),
      },
      env,
    );
    expect(codRes.status).toBe(201);
    const codJson = (await codRes.json()) as {
      order: {
        paymentMethod: string;
        paymentType: string;
        paymentStatus: string;
        orderStatus: string;
        shippingAddress: { shippingZone: string };
        pricing: { shippingFeeEgp: number; totalEgp: number };
      };
    };
    expect(codJson.order.paymentMethod).toBe('COD');
    expect(codJson.order.paymentType).toBe('COD');
    expect(codJson.order.paymentStatus).toBe('COD_PENDING');
    expect(codJson.order.orderStatus).toBe('PENDING');
    expect(codJson.order.shippingAddress.shippingZone).toBe('BENI_SUEF_WEST');
    expect(codJson.order.pricing.shippingFeeEgp).toBe(30);
    expect(codJson.order.pricing.totalEgp).toBe(280);
  });

  it('signs Google Apps Script bridge payloads with WebCrypto HMAC-SHA256 matching Code.gs verification', async () => {
    const { GasHmacDriveProvider } = await import('@/services/driveBridge');
    let capturedBody: {
      timestamp: number;
      nonce: string;
      action: string;
      payload: string;
      signature: string;
    } | null = null;

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body)) as typeof capturedBody;
      return new Response(JSON.stringify({ ok: true, data: { logged: true } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    try {
      const secret = 'test-gas-hmac-secret-12345';
      const provider = new GasHmacDriveProvider({
        FIREBASE_PROJECT_ID: 'apex-610b7',
        GAS_WEBAPP_URL: 'https://script.google.com/macros/s/demo/exec',
        GAS_SHARED_SECRET: secret,
      });

      await provider.logOrderToSheet({
        orderNumber: 'APX-2026-10099',
        createdAt: '2026-12-11T12:00:00.000Z',
        customerName: 'عميل اختبار',
        phone: '01012345678',
        governorate: 'بني سويف',
        shippingZoneLabel: 'بني سويف غرب',
        shippingFeeEgp: 30,
        paymentTypeLabel: 'دفع عند الاستلام',
        paymentMethod: 'COD',
        totalEgp: 280,
        orderStatus: 'PENDING',
      });

      expect(capturedBody).not.toBeNull();
      const body = capturedBody!;
      expect(body.action).toBe('LOG_ORDER');

      const hashDigest = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(body.payload),
      );
      const payloadHashHex = Array.from(new Uint8Array(hashDigest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      const signingInput = `${body.timestamp}.${body.nonce}.${body.action}.${payloadHashHex}`;
      const hmacKey = await crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['verify'],
      );
      const sigBytes = new Uint8Array(
        body.signature.match(/.{2}/g)!.map((hex) => parseInt(hex, 16)),
      );
      const isValid = await crypto.subtle.verify(
        'HMAC',
        hmacKey,
        sigBytes,
        new TextEncoder().encode(signingInput),
      );
      expect(isValid).toBe(true);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
