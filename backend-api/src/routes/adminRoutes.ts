import { Hono } from 'hono';
import { type AuthVariables, requireAdmin, requireAuth } from '@/middleware/authMiddleware';
import type { JwkLoader } from '@/security/firebaseTokenVerifier';
import { MAX_CATALOG_MEDIA_BYTES, validateImageBytes } from '@/security/imageValidator';
import {
  confirmOrderPayment,
  deleteOrderByAdmin,
  rejectOrderPayment,
  updateOrderStatusByAdmin,
} from '@/services/orderService';
import type {
  ActivityLogDoc,
  AdminPrivateSettingsDoc,
  CategoryDoc,
  CouponDoc,
  DriveStorageProvider,
  Env,
  FirestoreStore,
  InventoryLogDoc,
  NotificationDoc,
  OfferDoc,
  OrderDoc,
  PaymentDoc,
  ProductDoc,
  PublicSettingsDoc,
  UserDoc,
} from '@/types';
import { ApiError } from '@/utils/errors';
import {
  categorySchema,
  confirmOrderSchema,
  couponSchema,
  inventoryAdjustSchema,
  offerSchema,
  privateSettingsSchema,
  productSchema,
  publicSettingsSchema,
  rejectOrderSchema,
  updateOrderStatusSchema,
} from '@/validation/schemas';

function buildActivityLog(input: {
  adminUid: string;
  adminEmail: string;
  action: string;
  entityType: string;
  entityId: string;
  previousValue: unknown;
  newValue: unknown;
}): ActivityLogDoc {
  return {
    logId: `act-${crypto.randomUUID()}`,
    adminId: input.adminUid,
    adminEmail: input.adminEmail,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    previousValue: input.previousValue,
    newValue: input.newValue,
    timestamp: new Date().toISOString(),
  };
}

export function registerAdminRoutes(
  app: Hono<{ Bindings: Env; Variables: AuthVariables }>,
  deps: {
    getStore: (env: Env) => FirestoreStore;
    getDrive: (env: Env) => DriveStorageProvider;
    jwkLoader?: JwkLoader;
  },
) {
  app.use('/api/v1/admin/*', requireAuth(deps.jwkLoader), requireAdmin(deps.getStore));

  // --- Orders & Payment Proofs ---
  app.post('/api/v1/admin/orders/:orderId/confirm', async (c) => {
    const admin = c.get('adminUser')!;
    const raw = await c.req.json().catch(() => ({}));
    const parsed = confirmOrderSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiError(400, 'INVALID_INPUT', 'بيانات التأكيد غير صالحة.');
    }

    const order = await confirmOrderPayment(deps.getStore(c.env), {
      orderId: c.req.param('orderId'),
      adminUid: admin.uid,
      adminEmail: admin.email,
      internalNotes: parsed.data.internalNotes,
    });
    return c.json({ ok: true, order });
  });

  app.post('/api/v1/admin/orders/:orderId/reject', async (c) => {
    const admin = c.get('adminUser')!;
    const raw = await c.req.json().catch(() => null);
    const parsed = rejectOrderSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiError(400, 'REJECTION_REASON_REQUIRED', 'يرجى كتابة سبب واضح لرفض الدفع.');
    }

    const order = await rejectOrderPayment(deps.getStore(c.env), {
      orderId: c.req.param('orderId'),
      adminUid: admin.uid,
      adminEmail: admin.email,
      rejectionReason: parsed.data.rejectionReason,
      internalNotes: parsed.data.internalNotes,
    });
    return c.json({ ok: true, order });
  });

  app.patch('/api/v1/admin/orders/:orderId/status', async (c) => {
    const admin = c.get('adminUser')!;
    const raw = await c.req.json().catch(() => null);
    const parsed = updateOrderStatusSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiError(400, 'INVALID_STATUS_PAYLOAD', 'بيانات تحديث حالة الشحن غير صالحة.');
    }

    const order = await updateOrderStatusByAdmin(deps.getStore(c.env), {
      orderId: c.req.param('orderId'),
      adminUid: admin.uid,
      adminEmail: admin.email,
      toStatus: parsed.data.toStatus,
      note: parsed.data.note,
      carrier: parsed.data.carrier,
      trackingNumber: parsed.data.trackingNumber,
    });
    return c.json({ ok: true, order });
  });

  app.get('/api/v1/admin/orders/:orderId/payment-proof', async (c) => {
    const store = deps.getStore(c.env);
    const orderEntry = await store.getDoc<OrderDoc>('orders', c.req.param('orderId'));
    if (!orderEntry) {
      throw new ApiError(404, 'ORDER_NOT_FOUND', 'الطلب غير موجود.');
    }
    if (orderEntry.data.paymentMethod === 'COD') {
      throw new ApiError(
        404,
        'NO_PROOF_FOR_COD',
        'هذا الطلب بنظام الدفع عند الاستلام ولا يتطلب صورة تحويل.',
      );
    }
    const paymentEntry = await store.getDoc<PaymentDoc>('payments', orderEntry.data.paymentId);
    if (!paymentEntry || !paymentEntry.data.proofFileId) {
      throw new ApiError(404, 'PAYMENT_PROOF_NOT_FOUND', 'صورة إثبات الدفع غير متوفرة.');
    }

    const drive = deps.getDrive(c.env);
    const file = await drive.fetchPrivateFile(paymentEntry.data.proofFileId);
    return new Response(file.bytes, {
      status: 200,
      headers: {
        'Content-Type': file.mimeType,
        'Cache-Control': 'private, no-store, max-age=0',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  });

  app.delete('/api/v1/admin/orders/:orderId', async (c) => {
    const admin = c.get('adminUser')!;
    const result = await deleteOrderByAdmin(deps.getStore(c.env), {
      orderId: c.req.param('orderId'),
      adminUid: admin.uid,
      adminEmail: admin.email,
    });
    return c.json({ ok: true, ...result });
  });

  // --- Products ---
  app.post('/api/v1/admin/products', async (c) => {
    const admin = c.get('adminUser')!;
    const store = deps.getStore(c.env);
    const raw = await c.req.json().catch(() => null);
    const parsed = productSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiError(
        400,
        'INVALID_PRODUCT',
        'بيانات المنتج غير مكتملة.',
        parsed.error.flatten(),
      );
    }

    const data = parsed.data;
    const productId = data.productId || `prod-${crypto.randomUUID().slice(0, 8)}`;
    const nowIso = new Date().toISOString();
    const effectivePrice = data.discountPriceEgp ?? data.originalPriceEgp;
    const discountPct =
      data.discountPriceEgp && data.discountPriceEgp < data.originalPriceEgp
        ? Math.round(
            ((data.originalPriceEgp - data.discountPriceEgp) / data.originalPriceEgp) * 100,
          )
        : 0;

    const productDoc: ProductDoc = {
      productId,
      nameAr: data.nameAr,
      nameEn: data.nameEn,
      titleBoldPart: data.titleBoldPart || data.nameAr,
      titleLightPart: data.titleLightPart || '',
      slug: data.slug,
      shortDescriptionAr: data.shortDescriptionAr,
      descriptionAr: data.descriptionAr,
      benefitsAr: data.benefitsAr,
      instructionsAr: data.instructionsAr,
      specs: data.specs,
      images: data.images,
      originalPriceEgp: data.originalPriceEgp,
      discountPriceEgp: data.discountPriceEgp ?? null,
      priceEgp: effectivePrice,
      discountPercentage: discountPct,
      activeOfferId: null,
      sku: data.sku,
      unitLabelAr: data.unitLabelAr,
      stockQuantity: data.stockQuantity,
      reservedQuantity: 0,
      lowStockThreshold: data.lowStockThreshold,
      categoryId: data.categoryId,
      isActive: data.isActive,
      isFeatured: data.isFeatured,
      soldCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const act = buildActivityLog({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: 'CREATE_PRODUCT',
      entityType: 'product',
      entityId: productId,
      previousValue: null,
      newValue: { nameAr: productDoc.nameAr, priceEgp: productDoc.priceEgp },
    });

    await store.commit([
      {
        type: 'set',
        collection: 'products',
        id: productId,
        data: productDoc as unknown as Record<string, unknown>,
        precondition: { exists: false },
      },
      {
        type: 'set',
        collection: 'activity_logs',
        id: act.logId,
        data: act as unknown as Record<string, unknown>,
        precondition: { exists: false },
      },
    ]);

    return c.json({ ok: true, product: productDoc }, 201);
  });

  app.put('/api/v1/admin/products/:productId', async (c) => {
    const admin = c.get('adminUser')!;
    const store = deps.getStore(c.env);
    const productId = c.req.param('productId');
    const existing = await store.getDoc<ProductDoc>('products', productId);
    if (!existing) {
      throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'المنتج غير موجود.');
    }

    const raw = await c.req.json().catch(() => null);
    const parsed = productSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiError(
        400,
        'INVALID_PRODUCT',
        'بيانات تحديث المنتج غير صالحة.',
        parsed.error.flatten(),
      );
    }

    const data = parsed.data;
    const effectivePrice = data.discountPriceEgp ?? data.originalPriceEgp;
    const discountPct =
      data.discountPriceEgp && data.discountPriceEgp < data.originalPriceEgp
        ? Math.round(
            ((data.originalPriceEgp - data.discountPriceEgp) / data.originalPriceEgp) * 100,
          )
        : 0;

    const updated: ProductDoc = {
      ...existing.data,
      nameAr: data.nameAr,
      nameEn: data.nameEn,
      titleBoldPart: data.titleBoldPart || existing.data.titleBoldPart,
      titleLightPart: data.titleLightPart ?? existing.data.titleLightPart,
      slug: data.slug,
      shortDescriptionAr: data.shortDescriptionAr,
      descriptionAr: data.descriptionAr,
      benefitsAr: data.benefitsAr,
      instructionsAr: data.instructionsAr,
      specs: data.specs,
      images: data.images,
      originalPriceEgp: data.originalPriceEgp,
      discountPriceEgp: data.discountPriceEgp ?? null,
      priceEgp: effectivePrice,
      discountPercentage: discountPct,
      sku: data.sku,
      unitLabelAr: data.unitLabelAr,
      stockQuantity: data.stockQuantity,
      lowStockThreshold: data.lowStockThreshold,
      categoryId: data.categoryId,
      isActive: data.isActive,
      isFeatured: data.isFeatured,
      updatedAt: new Date().toISOString(),
    };

    const act = buildActivityLog({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: 'UPDATE_PRODUCT',
      entityType: 'product',
      entityId: productId,
      previousValue: {
        priceEgp: existing.data.priceEgp,
        stockQuantity: existing.data.stockQuantity,
      },
      newValue: { priceEgp: updated.priceEgp, stockQuantity: updated.stockQuantity },
    });

    await store.commit([
      {
        type: 'set',
        collection: 'products',
        id: productId,
        data: updated as unknown as Record<string, unknown>,
        precondition: existing.updateTime ? { updateTime: existing.updateTime } : { exists: true },
      },
      {
        type: 'set',
        collection: 'activity_logs',
        id: act.logId,
        data: act as unknown as Record<string, unknown>,
        precondition: { exists: false },
      },
    ]);

    return c.json({ ok: true, product: updated });
  });

  app.patch('/api/v1/admin/products/:productId/archive', async (c) => {
    const admin = c.get('adminUser')!;
    const store = deps.getStore(c.env);
    const productId = c.req.param('productId');
    const existing = await store.getDoc<ProductDoc>('products', productId);
    if (!existing) {
      throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'المنتج غير موجود.');
    }

    const updated: ProductDoc = {
      ...existing.data,
      isActive: !existing.data.isActive,
      updatedAt: new Date().toISOString(),
    };

    const act = buildActivityLog({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: updated.isActive ? 'ACTIVATE_PRODUCT' : 'ARCHIVE_PRODUCT',
      entityType: 'product',
      entityId: productId,
      previousValue: { isActive: existing.data.isActive },
      newValue: { isActive: updated.isActive },
    });

    await store.commit([
      {
        type: 'set',
        collection: 'products',
        id: productId,
        data: updated as unknown as Record<string, unknown>,
        precondition: existing.updateTime ? { updateTime: existing.updateTime } : { exists: true },
      },
      {
        type: 'set',
        collection: 'activity_logs',
        id: act.logId,
        data: act as unknown as Record<string, unknown>,
        precondition: { exists: false },
      },
    ]);

    return c.json({ ok: true, product: updated });
  });

  app.delete('/api/v1/admin/products/:productId', async (c) => {
    const admin = c.get('adminUser')!;
    const store = deps.getStore(c.env);
    const productId = c.req.param('productId');
    const existing = await store.getDoc<ProductDoc>('products', productId);
    if (!existing) {
      throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'المنتج غير موجود.');
    }

    const act = buildActivityLog({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: 'DELETE_PRODUCT',
      entityType: 'product',
      entityId: productId,
      previousValue: { nameAr: existing.data.nameAr, sku: existing.data.sku },
      newValue: null,
    });

    await store.commit([
      {
        type: 'delete',
        collection: 'products',
        id: productId,
        precondition: existing.updateTime ? { updateTime: existing.updateTime } : { exists: true },
      },
      {
        type: 'set',
        collection: 'activity_logs',
        id: act.logId,
        data: act as unknown as Record<string, unknown>,
        precondition: { exists: false },
      },
    ]);
    return c.json({ ok: true });
  });

  // --- Categories ---
  app.post('/api/v1/admin/categories', async (c) => {
    const admin = c.get('adminUser')!;
    const store = deps.getStore(c.env);
    const raw = await c.req.json().catch(() => null);
    const parsed = categorySchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiError(400, 'INVALID_CATEGORY', 'بيانات التصنيف غير صالحة.');
    }

    const categoryId = parsed.data.categoryId || `cat-${crypto.randomUUID().slice(0, 8)}`;
    const nowIso = new Date().toISOString();
    const docData: CategoryDoc = {
      ...parsed.data,
      categoryId,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const act = buildActivityLog({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: 'CREATE_CATEGORY',
      entityType: 'category',
      entityId: categoryId,
      previousValue: null,
      newValue: { nameAr: docData.nameAr },
    });

    await store.commit([
      {
        type: 'set',
        collection: 'categories',
        id: categoryId,
        data: docData as unknown as Record<string, unknown>,
        precondition: { exists: false },
      },
      {
        type: 'set',
        collection: 'activity_logs',
        id: act.logId,
        data: act as unknown as Record<string, unknown>,
        precondition: { exists: false },
      },
    ]);
    return c.json({ ok: true, category: docData }, 201);
  });

  app.put('/api/v1/admin/categories/:categoryId', async (c) => {
    const admin = c.get('adminUser')!;
    const store = deps.getStore(c.env);
    const categoryId = c.req.param('categoryId');
    const existing = await store.getDoc<CategoryDoc>('categories', categoryId);
    if (!existing) {
      throw new ApiError(404, 'CATEGORY_NOT_FOUND', 'التصنيف غير موجود.');
    }

    const raw = await c.req.json().catch(() => null);
    const parsed = categorySchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiError(400, 'INVALID_CATEGORY', 'بيانات تحديث التصنيف غير صالحة.');
    }

    const updated: CategoryDoc = {
      ...existing.data,
      ...parsed.data,
      categoryId,
      updatedAt: new Date().toISOString(),
    };
    const act = buildActivityLog({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: 'UPDATE_CATEGORY',
      entityType: 'category',
      entityId: categoryId,
      previousValue: existing.data,
      newValue: updated,
    });

    await store.commit([
      {
        type: 'set',
        collection: 'categories',
        id: categoryId,
        data: updated as unknown as Record<string, unknown>,
      },
      {
        type: 'set',
        collection: 'activity_logs',
        id: act.logId,
        data: act as unknown as Record<string, unknown>,
      },
    ]);
    return c.json({ ok: true, category: updated });
  });

  // --- Offers & Bundles ---
  app.post('/api/v1/admin/offers', async (c) => {
    const admin = c.get('adminUser')!;
    const store = deps.getStore(c.env);
    const raw = await c.req.json().catch(() => null);
    const parsed = offerSchema.safeParse(raw);
    if (!parsed.success || parsed.data.discountedPriceEgp > parsed.data.originalPriceEgp) {
      throw new ApiError(
        400,
        'INVALID_OFFER',
        'بيانات العرض غير صالحة أو السعر المخفض أعلى من الأصلي.',
      );
    }

    const d = parsed.data;
    const offerId = d.offerId || `offer-${crypto.randomUUID().slice(0, 8)}`;
    const nowIso = new Date().toISOString();
    const savingsEgp = Math.round(d.originalPriceEgp - d.discountedPriceEgp);
    const discountPct = Math.round((savingsEgp / d.originalPriceEgp) * 100);

    const offerDoc: OfferDoc = {
      offerId,
      titleAr: d.titleAr,
      titleBoldPart: d.titleBoldPart,
      titleLightPart: d.titleLightPart,
      slug: d.slug,
      descriptionAr: d.descriptionAr,
      offerType: d.offerType,
      bundleItems: d.bundleItems,
      productIds: d.bundleItems.map((b) => b.productId),
      originalPriceEgp: d.originalPriceEgp,
      discountedPriceEgp: d.discountedPriceEgp,
      discountPercentage: discountPct,
      savingsEgp,
      imageUrl: d.imageUrl,
      bannerFileId: d.bannerFileId,
      unitLabelAr: d.unitLabelAr,
      startDate: d.startDate ?? null,
      endDate: d.endDate ?? null,
      isActive: d.isActive,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const act = buildActivityLog({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: 'CREATE_OFFER',
      entityType: 'offer',
      entityId: offerId,
      previousValue: null,
      newValue: { titleAr: offerDoc.titleAr, discountedPriceEgp: offerDoc.discountedPriceEgp },
    });

    await store.commit([
      {
        type: 'set',
        collection: 'offers',
        id: offerId,
        data: offerDoc as unknown as Record<string, unknown>,
      },
      {
        type: 'set',
        collection: 'activity_logs',
        id: act.logId,
        data: act as unknown as Record<string, unknown>,
      },
    ]);
    return c.json({ ok: true, offer: offerDoc }, 201);
  });

  app.put('/api/v1/admin/offers/:offerId', async (c) => {
    const admin = c.get('adminUser')!;
    const store = deps.getStore(c.env);
    const offerId = c.req.param('offerId');
    const existing = await store.getDoc<OfferDoc>('offers', offerId);
    if (!existing) {
      throw new ApiError(404, 'OFFER_NOT_FOUND', 'العرض غير موجود.');
    }

    const raw = await c.req.json().catch(() => null);
    const parsed = offerSchema.safeParse(raw);
    if (!parsed.success || parsed.data.discountedPriceEgp > parsed.data.originalPriceEgp) {
      throw new ApiError(400, 'INVALID_OFFER', 'بيانات تحديث العرض غير صالحة.');
    }

    const d = parsed.data;
    const savingsEgp = Math.round(d.originalPriceEgp - d.discountedPriceEgp);
    const discountPct = Math.round((savingsEgp / d.originalPriceEgp) * 100);

    const updated: OfferDoc = {
      ...existing.data,
      ...d,
      offerId,
      productIds: d.bundleItems.map((b) => b.productId),
      discountPercentage: discountPct,
      savingsEgp,
      updatedAt: new Date().toISOString(),
    };

    const act = buildActivityLog({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: 'UPDATE_OFFER',
      entityType: 'offer',
      entityId: offerId,
      previousValue: { discountedPriceEgp: existing.data.discountedPriceEgp },
      newValue: { discountedPriceEgp: updated.discountedPriceEgp },
    });

    await store.commit([
      {
        type: 'set',
        collection: 'offers',
        id: offerId,
        data: updated as unknown as Record<string, unknown>,
      },
      {
        type: 'set',
        collection: 'activity_logs',
        id: act.logId,
        data: act as unknown as Record<string, unknown>,
      },
    ]);
    return c.json({ ok: true, offer: updated });
  });

  app.delete('/api/v1/admin/offers/:offerId', async (c) => {
    const admin = c.get('adminUser')!;
    const store = deps.getStore(c.env);
    const offerId = c.req.param('offerId');
    const existing = await store.getDoc<OfferDoc>('offers', offerId);
    if (!existing) {
      throw new ApiError(404, 'OFFER_NOT_FOUND', 'العرض غير موجود.');
    }

    const act = buildActivityLog({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: 'DELETE_OFFER',
      entityType: 'offer',
      entityId: offerId,
      previousValue: existing.data,
      newValue: null,
    });

    await store.commit([
      { type: 'delete', collection: 'offers', id: offerId },
      {
        type: 'set',
        collection: 'activity_logs',
        id: act.logId,
        data: act as unknown as Record<string, unknown>,
      },
    ]);
    return c.json({ ok: true });
  });

  // --- Inventory Adjustments ---
  app.post('/api/v1/admin/inventory/adjust', async (c) => {
    const admin = c.get('adminUser')!;
    const store = deps.getStore(c.env);
    const raw = await c.req.json().catch(() => null);
    const parsed = inventoryAdjustSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiError(400, 'INVALID_INVENTORY_ADJUSTMENT', 'بيانات تعديل المخزون غير صالحة.');
    }

    const existing = await store.getDoc<ProductDoc>('products', parsed.data.productId);
    if (!existing) {
      throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'المنتج غير موجود.');
    }

    const prevStock = existing.data.stockQuantity;
    const newStock = prevStock + parsed.data.delta;
    if (newStock < 0) {
      throw new ApiError(
        400,
        'NEGATIVE_STOCK_NOT_ALLOWED',
        'لا يمكن أن يصبح رصيد المخزون أقل من صفر.',
      );
    }

    const nowIso = new Date().toISOString();
    const updatedProduct: ProductDoc = {
      ...existing.data,
      stockQuantity: newStock,
      updatedAt: nowIso,
    };

    const invLog: InventoryLogDoc = {
      logId: `inv-${crypto.randomUUID()}`,
      productId: existing.id,
      orderId: null,
      changeDelta: parsed.data.delta,
      previousStock: prevStock,
      newStock,
      reason: 'ADMIN_ADJUST',
      actorId: admin.uid,
      note: parsed.data.note,
      timestamp: nowIso,
    };

    const act = buildActivityLog({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: 'ADJUST_INVENTORY',
      entityType: 'product',
      entityId: existing.id,
      previousValue: { stockQuantity: prevStock },
      newValue: { stockQuantity: newStock, note: parsed.data.note },
    });

    await store.commit([
      {
        type: 'set',
        collection: 'products',
        id: existing.id,
        data: updatedProduct as unknown as Record<string, unknown>,
        precondition: existing.updateTime ? { updateTime: existing.updateTime } : { exists: true },
      },
      {
        type: 'set',
        collection: 'inventory_logs',
        id: invLog.logId,
        data: invLog as unknown as Record<string, unknown>,
      },
      {
        type: 'set',
        collection: 'activity_logs',
        id: act.logId,
        data: act as unknown as Record<string, unknown>,
      },
    ]);

    return c.json({ ok: true, product: updatedProduct, inventoryLog: invLog });
  });

  // --- Coupons ---
  app.post('/api/v1/admin/coupons', async (c) => {
    const admin = c.get('adminUser')!;
    const store = deps.getStore(c.env);
    const raw = await c.req.json().catch(() => null);
    const parsed = couponSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiError(400, 'INVALID_COUPON', 'بيانات الكوبون غير صالحة.');
    }

    const code = parsed.data.code.trim().toUpperCase();
    const nowIso = new Date().toISOString();
    const couponDoc: CouponDoc = {
      couponId: code,
      code,
      discountType: parsed.data.discountType,
      discountValue: parsed.data.discountValue,
      maximumDiscountEgp: parsed.data.maximumDiscountEgp ?? null,
      minimumOrderEgp: parsed.data.minimumOrderEgp,
      usageLimit: parsed.data.usageLimit ?? null,
      usedCount: 0,
      restrictedProductIds: parsed.data.restrictedProductIds,
      startDate: parsed.data.startDate ?? null,
      endDate: parsed.data.endDate ?? null,
      isActive: parsed.data.isActive,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const act = buildActivityLog({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: 'CREATE_COUPON',
      entityType: 'coupon',
      entityId: code,
      previousValue: null,
      newValue: couponDoc,
    });

    await store.commit([
      {
        type: 'set',
        collection: 'coupons',
        id: code,
        data: couponDoc as unknown as Record<string, unknown>,
        precondition: { exists: false },
      },
      {
        type: 'set',
        collection: 'activity_logs',
        id: act.logId,
        data: act as unknown as Record<string, unknown>,
      },
    ]);
    return c.json({ ok: true, coupon: couponDoc }, 201);
  });

  app.put('/api/v1/admin/coupons/:code', async (c) => {
    const admin = c.get('adminUser')!;
    const store = deps.getStore(c.env);
    const code = c.req.param('code').trim().toUpperCase();
    const existing = await store.getDoc<CouponDoc>('coupons', code);
    if (!existing) {
      throw new ApiError(404, 'COUPON_NOT_FOUND', 'الكوبون غير موجود.');
    }

    const raw = await c.req.json().catch(() => null);
    const parsed = couponSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiError(400, 'INVALID_COUPON', 'بيانات تحديث الكوبون غير صالحة.');
    }

    const updated: CouponDoc = {
      ...existing.data,
      discountType: parsed.data.discountType,
      discountValue: parsed.data.discountValue,
      maximumDiscountEgp: parsed.data.maximumDiscountEgp ?? null,
      minimumOrderEgp: parsed.data.minimumOrderEgp,
      usageLimit: parsed.data.usageLimit ?? null,
      restrictedProductIds: parsed.data.restrictedProductIds,
      startDate: parsed.data.startDate ?? null,
      endDate: parsed.data.endDate ?? null,
      isActive: parsed.data.isActive,
      updatedAt: new Date().toISOString(),
    };

    const act = buildActivityLog({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: 'UPDATE_COUPON',
      entityType: 'coupon',
      entityId: code,
      previousValue: existing.data,
      newValue: updated,
    });

    await store.commit([
      {
        type: 'set',
        collection: 'coupons',
        id: code,
        data: updated as unknown as Record<string, unknown>,
      },
      {
        type: 'set',
        collection: 'activity_logs',
        id: act.logId,
        data: act as unknown as Record<string, unknown>,
      },
    ]);
    return c.json({ ok: true, coupon: updated });
  });

  app.delete('/api/v1/admin/coupons/:code', async (c) => {
    const admin = c.get('adminUser')!;
    const store = deps.getStore(c.env);
    const code = c.req.param('code').trim().toUpperCase();
    const existing = await store.getDoc<CouponDoc>('coupons', code);
    if (!existing) {
      throw new ApiError(404, 'COUPON_NOT_FOUND', 'الكوبون غير موجود.');
    }

    const act = buildActivityLog({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: 'DELETE_COUPON',
      entityType: 'coupon',
      entityId: code,
      previousValue: existing.data,
      newValue: null,
    });

    await store.commit([
      { type: 'delete', collection: 'coupons', id: code },
      {
        type: 'set',
        collection: 'activity_logs',
        id: act.logId,
        data: act as unknown as Record<string, unknown>,
      },
    ]);
    return c.json({ ok: true });
  });

  // --- Store Settings ---
  app.put('/api/v1/admin/settings/public', async (c) => {
    const admin = c.get('adminUser')!;
    const store = deps.getStore(c.env);
    const raw = await c.req.json().catch(() => null);
    const parsed = publicSettingsSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiError(
        400,
        'INVALID_SETTINGS',
        'بيانات الإعدادات العامة غير صالحة.',
        parsed.error.flatten(),
      );
    }

    const existing = await store.getDoc<PublicSettingsDoc>('settings', 'public_storefront');
    const updated: PublicSettingsDoc = {
      ...parsed.data,
      currency: 'EGP',
      updatedAt: new Date().toISOString(),
    };

    const act = buildActivityLog({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: 'UPDATE_PUBLIC_SETTINGS',
      entityType: 'settings',
      entityId: 'public_storefront',
      previousValue: existing?.data ?? null,
      newValue: updated,
    });

    await store.commit([
      {
        type: 'set',
        collection: 'settings',
        id: 'public_storefront',
        data: updated as unknown as Record<string, unknown>,
      },
      {
        type: 'set',
        collection: 'activity_logs',
        id: act.logId,
        data: act as unknown as Record<string, unknown>,
      },
    ]);

    return c.json({ ok: true, settings: updated });
  });

  app.put('/api/v1/admin/settings/private', async (c) => {
    const admin = c.get('adminUser')!;
    const store = deps.getStore(c.env);
    const raw = await c.req.json().catch(() => null);
    const parsed = privateSettingsSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiError(400, 'INVALID_PRIVATE_SETTINGS', 'بيانات إعدادات الإدارة غير صالحة.');
    }

    const updated: AdminPrivateSettingsDoc = {
      ...parsed.data,
      updatedAt: new Date().toISOString(),
    };

    const act = buildActivityLog({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: 'UPDATE_PRIVATE_SETTINGS',
      entityType: 'settings',
      entityId: 'admin_private',
      previousValue: '[REDACTED]',
      newValue: '[UPDATED]',
    });

    await store.commit([
      {
        type: 'set',
        collection: 'settings',
        id: 'admin_private',
        data: updated as unknown as Record<string, unknown>,
      },
      {
        type: 'set',
        collection: 'activity_logs',
        id: act.logId,
        data: act as unknown as Record<string, unknown>,
      },
    ]);

    return c.json({ ok: true, settings: updated });
  });

  // --- Admin Cleanup / Delete Endpoints (Categories, Customers, Activity Logs) ---
  app.delete('/api/v1/admin/categories/:categoryId', async (c) => {
    const admin = c.get('adminUser')!;
    const store = deps.getStore(c.env);
    const categoryId = c.req.param('categoryId');
    const existing = await store.getDoc<CategoryDoc>('categories', categoryId);
    if (!existing) {
      throw new ApiError(404, 'CATEGORY_NOT_FOUND', 'التصنيف غير موجود.');
    }

    const act = buildActivityLog({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: 'DELETE_CATEGORY',
      entityType: 'category',
      entityId: categoryId,
      previousValue: { nameAr: existing.data.nameAr },
      newValue: null,
    });

    await store.commit([
      {
        type: 'delete',
        collection: 'categories',
        id: categoryId,
        precondition: existing.updateTime ? { updateTime: existing.updateTime } : { exists: true },
      },
      {
        type: 'set',
        collection: 'activity_logs',
        id: act.logId,
        data: act as unknown as Record<string, unknown>,
        precondition: { exists: false },
      },
    ]);
    return c.json({ ok: true });
  });

  app.delete('/api/v1/admin/customers/:uid', async (c) => {
    const admin = c.get('adminUser')!;
    const store = deps.getStore(c.env);
    const uid = c.req.param('uid');
    if (uid === admin.uid) {
      throw new ApiError(400, 'CANNOT_DELETE_SELF', 'لا يمكنك حذف حساب المدير النشط حالياً.');
    }

    const userEntry = await store.getDoc<UserDoc>('users', uid);
    if (!userEntry) {
      throw new ApiError(404, 'CUSTOMER_NOT_FOUND', 'حساب العميل غير موجود.');
    }
    if (userEntry.data.role === 'ADMIN') {
      throw new ApiError(
        400,
        'CANNOT_DELETE_ADMIN',
        'لا يمكن حذف حسابات الإدارة من قائمة العملاء.',
      );
    }

    const deleteOrders = c.req.query('deleteOrders') === 'true';
    let deletedOrdersCount = 0;

    if (deleteOrders) {
      const allOrders = await store.listDocs<OrderDoc>('orders');
      const customerOrders = allOrders.filter((o) => o.data.customerId === uid);
      for (const ord of customerOrders) {
        await deleteOrderByAdmin(store, {
          orderId: ord.id,
          adminUid: admin.uid,
          adminEmail: admin.email,
        });
        deletedOrdersCount += 1;
      }
    }

    const allNotifications = await store.listDocs<NotificationDoc>('notifications');
    const writes: Array<import('@/types').AtomicWriteOp> = [];
    for (const notif of allNotifications) {
      if (notif.data.customerId === uid) {
        writes.push({ type: 'delete', collection: 'notifications', id: notif.id });
      }
    }
    writes.push({
      type: 'delete',
      collection: 'users',
      id: uid,
    });

    const act = buildActivityLog({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: 'DELETE_CUSTOMER',
      entityType: 'customer',
      entityId: uid,
      previousValue: {
        email: userEntry.data.email,
        name: userEntry.data.name,
        deletedOrdersCount,
      },
      newValue: null,
    });
    writes.push({
      type: 'set',
      collection: 'activity_logs',
      id: act.logId,
      data: act as unknown as Record<string, unknown>,
      precondition: { exists: false },
    });

    await store.commit(writes);
    return c.json({ ok: true, deletedUid: uid, deletedOrdersCount });
  });

  app.delete('/api/v1/admin/activity-logs/:logId', async (c) => {
    const store = deps.getStore(c.env);
    const logId = c.req.param('logId');
    const existing = await store.getDoc<ActivityLogDoc>('activity_logs', logId);
    if (!existing) {
      throw new ApiError(404, 'LOG_NOT_FOUND', 'السجل غير موجود.');
    }
    await store.commit([{ type: 'delete', collection: 'activity_logs', id: logId }]);
    return c.json({ ok: true });
  });

  // --- Catalog & Banner Media Upload ---
  app.post('/api/v1/admin/media/upload', async (c) => {
    const form = await c.req.formData().catch(() => null);
    if (!form) {
      throw new ApiError(400, 'INVALID_FORM_DATA', 'يرجى إرسال ملف الصورة عبر FormData.');
    }

    const filePart = form.get('file');
    const targetFolderRaw = form.get('targetFolder');
    const targetFolder = targetFolderRaw === 'BANNERS' ? 'BANNERS' : 'PRODUCTS';

    if (!filePart || typeof filePart === 'string') {
      throw new ApiError(400, 'MISSING_FILE', 'لم يتم إرفاق أي ملف صورة.');
    }

    const uploadedFile = filePart as File;
    const bytes = new Uint8Array(await uploadedFile.arrayBuffer());
    const { mimeType } = validateImageBytes(bytes, MAX_CATALOG_MEDIA_BYTES);

    const store = deps.getStore(c.env);
    const privateSettings = await store.getDoc<AdminPrivateSettingsDoc>(
      'settings',
      'admin_private',
    );
    const folderId =
      targetFolder === 'BANNERS'
        ? (privateSettings?.data.driveFolders?.bannersFolderId ?? 'BANNERS')
        : (privateSettings?.data.driveFolders?.productsFolderId ?? 'PRODUCTS');

    const drive = deps.getDrive(c.env);
    const result = await drive.uploadCatalogMedia({
      targetFolder,
      folderId,
      fileName: uploadedFile.name || 'media.jpg',
      mimeType,
      bytes,
    });

    return c.json(
      {
        ok: true,
        fileId: result.fileId,
        proxyUrl: `/api/v1/media/${result.fileId}`,
        mimeType: result.mimeType,
        sizeBytes: result.sizeBytes,
      },
      201,
    );
  });
}
