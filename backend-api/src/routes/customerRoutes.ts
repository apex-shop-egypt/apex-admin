import { Hono } from 'hono';
import {
  type AuthVariables,
  requireAuth,
  requireVerifiedCustomer,
} from '@/middleware/authMiddleware';
import type { JwkLoader } from '@/security/firebaseTokenVerifier';
import { submitManualPaymentOrder } from '@/services/orderService';
import { calculateTrustedOrderPricing } from '@/services/pricingEngine';
import type {
  CouponDoc,
  DriveStorageProvider,
  Env,
  FirestoreStore,
  OfferDoc,
  ProductDoc,
  PublicSettingsDoc,
} from '@/types';
import { ApiError } from '@/utils/errors';
import {
  couponValidateSchema,
  orderJsonRequestSchema,
  orderMetadataSchema,
  quoteRequestSchema,
} from '@/validation/schemas';

function decodeBase64Bytes(raw: string): Uint8Array {
  const cleaned = raw.replace(/^data:[^;]+;base64,/, '').trim();
  let binary: string;
  try {
    binary = atob(cleaned);
  } catch {
    throw new ApiError(400, 'INVALID_IMAGE_BASE64', 'بيانات صورة إثبات الدفع غير صالحة.');
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function registerCustomerRoutes(
  app: Hono<{ Bindings: Env; Variables: AuthVariables }>,
  deps: {
    getStore: (env: Env) => FirestoreStore;
    getDrive: (env: Env) => DriveStorageProvider;
    jwkLoader?: JwkLoader;
  },
) {
  app.use('/api/v1/checkout/*', requireAuth(deps.jwkLoader));
  app.use('/api/v1/coupons/*', requireAuth(deps.jwkLoader));
  app.use('/api/v1/orders', requireAuth(deps.jwkLoader));
  app.use('/api/v1/orders/*', requireAuth(deps.jwkLoader));

  app.post('/api/v1/checkout/quote', async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = quoteRequestSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiError(
        400,
        'INVALID_QUOTE_REQUEST',
        'بيانات السلة غير مكتملة أو غير صالحة.',
        parsed.error.flatten(),
      );
    }

    const store = deps.getStore(c.env);
    const [products, offers, settingsEntry, couponEntry] = await Promise.all([
      store.listDocs<ProductDoc>('products'),
      store.listDocs<OfferDoc>('offers'),
      store.getDoc<PublicSettingsDoc>('settings', 'public_storefront'),
      parsed.data.couponCode?.trim()
        ? store.getDoc<CouponDoc>('coupons', parsed.data.couponCode.trim().toUpperCase())
        : Promise.resolve(null),
    ]);

    if (!settingsEntry) {
      throw new ApiError(503, 'STORE_SETTINGS_MISSING', 'إعدادات المتجر غير مهيأة بعد.');
    }

    const breakdown = calculateTrustedOrderPricing({
      lines: parsed.data.lines,
      productsById: new Map(products.map((p) => [p.data.productId || p.id, p])),
      offersById: new Map(offers.map((o) => [o.data.offerId || o.id, o])),
      couponDoc: couponEntry,
      requestedCouponCode: parsed.data.couponCode,
      governorate: parsed.data.governorate,
      shippingZone: parsed.data.shippingZone,
      settings: settingsEntry.data,
    });

    return c.json({
      ok: true,
      quote: {
        items: breakdown.items,
        subtotalEgp: breakdown.subtotalEgp,
        offerSavingsEgp: breakdown.offerSavingsEgp,
        couponCode: breakdown.couponCode,
        couponDiscountEgp: breakdown.couponDiscountEgp,
        shippingFeeEgp: breakdown.shippingFeeEgp,
        totalEgp: breakdown.totalEgp,
        currency: 'EGP',
      },
    });
  });

  app.post('/api/v1/coupons/validate', async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = couponValidateSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiError(400, 'INVALID_COUPON_REQUEST', 'يرجى إدخال كود خصم صحيح مع سلة نشطة.');
    }

    const store = deps.getStore(c.env);
    const [products, offers, settingsEntry, couponEntry] = await Promise.all([
      store.listDocs<ProductDoc>('products'),
      store.listDocs<OfferDoc>('offers'),
      store.getDoc<PublicSettingsDoc>('settings', 'public_storefront'),
      store.getDoc<CouponDoc>('coupons', parsed.data.code.trim().toUpperCase()),
    ]);

    if (!settingsEntry) {
      throw new ApiError(503, 'STORE_SETTINGS_MISSING', 'إعدادات المتجر غير مهيأة بعد.');
    }

    const breakdown = calculateTrustedOrderPricing({
      lines: parsed.data.lines,
      productsById: new Map(products.map((p) => [p.data.productId || p.id, p])),
      offersById: new Map(offers.map((o) => [o.data.offerId || o.id, o])),
      couponDoc: couponEntry,
      requestedCouponCode: parsed.data.code,
      settings: settingsEntry.data,
    });

    return c.json({
      ok: true,
      couponCode: breakdown.couponCode,
      couponDiscountEgp: breakdown.couponDiscountEgp,
      totalEgp: breakdown.totalEgp,
    });
  });

  app.post('/api/v1/orders', requireVerifiedCustomer(), async (c) => {
    const idempotencyKey = c.req.header('X-Idempotency-Key') || '';
    const authToken = c.get('authToken');
    const contentType = c.req.header('Content-Type') || '';

    let metadataRaw: unknown;
    let proofBytes: Uint8Array | undefined;
    let proofFileName = 'payment-proof.jpg';

    if (contentType.includes('multipart/form-data')) {
      const form = await c.req.formData();
      const payloadStr = form.get('payload');
      const filePart = form.get('proof');
      if (typeof payloadStr !== 'string') {
        throw new ApiError(400, 'INVALID_MULTIPART', 'يرجى إرسال بيانات الطلب بصيغة صحيحة.');
      }
      try {
        metadataRaw = JSON.parse(payloadStr);
      } catch {
        throw new ApiError(400, 'INVALID_PAYLOAD_JSON', 'بيانات الطلب غير صالحة.');
      }
      if (filePart && typeof filePart !== 'string') {
        const uploaded = filePart as File;
        proofFileName = uploaded.name || proofFileName;
        proofBytes = new Uint8Array(await uploaded.arrayBuffer());
      }
    } else {
      const rawJson = await c.req.json().catch(() => null);
      const parsedJson = orderJsonRequestSchema.safeParse(rawJson);
      if (!parsedJson.success) {
        throw new ApiError(
          400,
          'INVALID_ORDER_PAYLOAD',
          'بيانات الطلب غير مكتملة.',
          parsedJson.error.flatten(),
        );
      }
      metadataRaw = parsedJson.data;
      if (parsedJson.data.proofFileName) {
        proofFileName = parsedJson.data.proofFileName;
      }
      if (parsedJson.data.proofBase64 && parsedJson.data.proofBase64.trim().length > 0) {
        proofBytes = decodeBase64Bytes(parsedJson.data.proofBase64);
      }
    }

    const parsedMeta = orderMetadataSchema.safeParse(metadataRaw);
    if (!parsedMeta.success) {
      throw new ApiError(
        400,
        'INVALID_ORDER_METADATA',
        'يرجى مراجعة بيانات التوصيل والدفع.',
        parsedMeta.error.flatten(),
      );
    }

    const result = await submitManualPaymentOrder(deps.getStore(c.env), deps.getDrive(c.env), {
      customerUid: authToken.uid,
      customerEmail: authToken.email,
      customerName: authToken.name || parsedMeta.data.shippingAddress.recipientName,
      idempotencyKey,
      lines: parsedMeta.data.lines,
      couponCode: parsedMeta.data.couponCode,
      paymentMethod: parsedMeta.data.paymentMethod,
      targetAccountNumber: parsedMeta.data.targetAccountNumber,
      senderPhone: parsedMeta.data.senderPhone,
      shippingAddress: parsedMeta.data.shippingAddress,
      proofBytes,
      proofFileName,
    });

    const isCod = result.order.paymentMethod === 'COD';
    return c.json(
      {
        ok: true,
        replayed: result.replayed,
        messageAr: isCod
          ? 'تم تسجيل طلبك للدفع عند الاستلام بنجاح، وسيتواصل معك فريق خدمة العملاء على واتساب لتأكيد الطلب.'
          : 'طلبك تحت المراجعة، وسيتم إشعارك بمجرد مراجعة الدفع.',
        order: result.order,
      },
      result.replayed ? 200 : 201,
    );
  });
}
