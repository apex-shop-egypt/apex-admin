import { validateImageBytes, MAX_PAYMENT_PROOF_BYTES } from '@/security/imageValidator';
import { calculateTrustedOrderPricing, type RequestedCartLine } from '@/services/pricingEngine';
import type {
  ActivityLogDoc,
  AdminPrivateSettingsDoc,
  AnalyticsDailyDoc,
  AtomicWriteOp,
  CounterDoc,
  CouponDoc,
  DriveStorageProvider,
  FirestoreStore,
  IdempotencyDoc,
  InventoryLogDoc,
  NotificationDoc,
  OfferDoc,
  OrderDoc,
  OrderStatus,
  PaymentDoc,
  PaymentMethod,
  PaymentStatus,
  PaymentType,
  ProductDoc,
  PublicSettingsDoc,
  ShippingZone,
  StoredDoc,
  UserDoc,
} from '@/types';
import {
  getShippingZoneLabelAr,
  isValidEgyptianPhone,
  normalizeEgyptianPhone,
  resolveShippingFeeEgp,
} from '@/utils/egypt';
import { ApiError, ConcurrencyConflictError } from '@/utils/errors';

export interface SubmitOrderInput {
  customerUid: string;
  customerEmail: string;
  customerName: string;
  idempotencyKey: string;
  lines: RequestedCartLine[];
  couponCode?: string | null;
  paymentMethod: PaymentMethod;
  targetAccountNumber?: string;
  senderPhone?: string;
  shippingAddress: {
    recipientName: string;
    phone: string;
    governorate: string;
    shippingZone?: ShippingZone;
    city: string;
    streetAddress: string;
    landmark?: string;
  };
  proofBytes?: Uint8Array;
  proofFileName?: string;
}

const VALID_ADMIN_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING: ['CANCELLED'],
  CONFIRMED: ['PROCESSING', 'CANCELLED'],
  PROCESSING: ['SHIPPED', 'CANCELLED'],
  SHIPPED: ['DELIVERED'],
  DELIVERED: [],
  REJECTED: [],
  CANCELLED: [],
};

function todayDateKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function emptyDailyAnalytics(dateKey: string): AnalyticsDailyDoc {
  return {
    date: dateKey,
    ordersSubmittedCount: 0,
    ordersConfirmedCount: 0,
    ordersRejectedCount: 0,
    ordersDeliveredCount: 0,
    grossSubmittedValueEgp: 0,
    confirmedRevenueEgp: 0,
    paymentMethodCounts: { WALLET: 0, INSTAPAY: 0, COD: 0 },
    productUnitsConfirmed: {},
  };
}

function aggregateOrderUnitsByProduct(order: OrderDoc): Map<string, number> {
  const unitsMap = new Map<string, number>();
  for (const item of order.items) {
    for (const sd of item.stockDeductions) {
      unitsMap.set(sd.productId, (unitsMap.get(sd.productId) ?? 0) + sd.units);
    }
  }
  return unitsMap;
}

async function runWithConcurrencyRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let attempt = 0;
  while (true) {
    attempt += 1;
    try {
      return await fn();
    } catch (err) {
      if (err instanceof ConcurrencyConflictError && attempt < maxAttempts) {
        continue;
      }
      throw err;
    }
  }
}

export async function submitManualPaymentOrder(
  store: FirestoreStore,
  drive: DriveStorageProvider,
  input: SubmitOrderInput,
): Promise<{ order: OrderDoc; replayed: boolean }> {
  const idempKeyClean = input.idempotencyKey.trim();
  if (idempKeyClean.length < 8 || idempKeyClean.length > 128) {
    throw new ApiError(
      400,
      'INVALID_IDEMPOTENCY_KEY',
      'معرف الطلب المؤقت X-Idempotency-Key مطلوب.',
    );
  }

  const idempDocId = `${input.customerUid}_${idempKeyClean}`;
  const existingIdemp = await store.getDoc<IdempotencyDoc>('idempotency_keys', idempDocId);
  if (existingIdemp) {
    const existingOrder = await store.getDoc<OrderDoc>('orders', existingIdemp.data.orderId);
    if (existingOrder) {
      return { order: existingOrder.data, replayed: true };
    }
  }

  const normalizedShippingPhone = normalizeEgyptianPhone(input.shippingAddress.phone);
  if (!isValidEgyptianPhone(normalizedShippingPhone)) {
    throw new ApiError(400, 'INVALID_PHONE', 'يرجى إدخال رقم هاتف مصري صحيح للتوصيل (11 رقماً).');
  }

  const isCod = input.paymentMethod === 'COD';
  const paymentType: PaymentType = isCod ? 'COD' : 'ELECTRONIC';

  const publicSettingsEntry = await store.getDoc<PublicSettingsDoc>(
    'settings',
    'public_storefront',
  );
  if (!publicSettingsEntry) {
    throw new ApiError(503, 'STORE_SETTINGS_MISSING', 'إعدادات المتجر غير مهيأة بعد.');
  }
  const settings = publicSettingsEntry.data;

  // Enforce Beni Suef East/West or outside flat fee rules before touching Drive
  const normalizedZone: ShippingZone =
    input.shippingAddress.governorate.trim() === 'بني سويف'
      ? (input.shippingAddress.shippingZone ?? 'OTHER')
      : 'OTHER';
  resolveShippingFeeEgp(input.shippingAddress.governorate, normalizedZone, settings);

  let normalizedSenderPhone = normalizedShippingPhone;
  let targetAccountNumber = 'COD';
  let validatedMime = 'none';
  let validatedSize = 0;

  if (isCod) {
    if (settings.codEnabled === false) {
      throw new ApiError(400, 'COD_DISABLED', 'خدمة الدفع عند الاستلام معطلة حالياً.');
    }
  } else {
    normalizedSenderPhone = normalizeEgyptianPhone(input.senderPhone ?? '');
    if (!isValidEgyptianPhone(normalizedSenderPhone)) {
      throw new ApiError(
        400,
        'INVALID_PHONE',
        'يرجى إدخال رقم الهاتف المحوّل منه بشكل صحيح (11 رقماً).',
      );
    }
    if (!input.proofBytes || input.proofBytes.byteLength === 0) {
      throw new ApiError(400, 'PAYMENT_PROOF_REQUIRED', 'يرجى إرفاق صورة إثبات الدفع الإلكتروني.');
    }
    const imgCheck = validateImageBytes(input.proofBytes, MAX_PAYMENT_PROOF_BYTES);
    validatedMime = imgCheck.mimeType;
    validatedSize = imgCheck.sizeBytes;

    const matchingAccount = settings.paymentAccounts.find(
      (acc) => acc.isActive && acc.number === (input.targetAccountNumber ?? '').trim(),
    );
    if (!matchingAccount) {
      throw new ApiError(400, 'INVALID_PAYMENT_ACCOUNT', 'حساب الاستلام المختار غير متاح حالياً.');
    }
    if (input.paymentMethod === 'INSTAPAY' && !matchingAccount.supportsInstaPay) {
      throw new ApiError(
        400,
        'INSTAPAY_NOT_SUPPORTED_ON_ACCOUNT',
        `الرقم ${matchingAccount.number} مخصص للمحفظة الإلكترونية فقط ولا يدعم إنستا باي.`,
      );
    }
    if (input.paymentMethod === 'WALLET' && !matchingAccount.supportsWallet) {
      throw new ApiError(
        400,
        'WALLET_NOT_SUPPORTED_ON_ACCOUNT',
        `الرقم ${matchingAccount.number} لا يدعم المحفظة الإلكترونية حالياً.`,
      );
    }
    targetAccountNumber = matchingAccount.number;
  }

  const adminPrivateEntry = await store.getDoc<AdminPrivateSettingsDoc>(
    'settings',
    'admin_private',
  );
  const paymentProofsFolderId =
    adminPrivateEntry?.data.driveFolders?.paymentProofsFolderId ??
    '1fRIZAVUJlHxdQJL4BH4uZqyfMv3j-UX5';

  const [allProducts, allOffers, couponEntry] = await Promise.all([
    store.listDocs<ProductDoc>('products'),
    store.listDocs<OfferDoc>('offers'),
    input.couponCode?.trim()
      ? store.getDoc<CouponDoc>('coupons', input.couponCode.trim().toUpperCase())
      : Promise.resolve(null),
  ]);

  const preProductsById = new Map(allProducts.map((p) => [p.data.productId || p.id, p]));
  const preOffersById = new Map(allOffers.map((o) => [o.data.offerId || o.id, o]));

  // Pre-validate cart & stock before uploading any binary proof to Drive
  calculateTrustedOrderPricing({
    lines: input.lines,
    productsById: preProductsById,
    offersById: preOffersById,
    couponDoc: couponEntry,
    requestedCouponCode: input.couponCode,
    governorate: input.shippingAddress.governorate,
    shippingZone: normalizedZone,
    settings,
  });

  const orderId = `ord-${crypto.randomUUID()}`;
  const paymentId = `pay-${crypto.randomUUID()}`;
  const provisionalNumber = `APX-${new Date().getUTCFullYear()}-${orderId.slice(-5).toUpperCase()}`;

  let driveUploadFileId = '';
  let driveUploadFolderId = '';
  if (!isCod && input.proofBytes) {
    const driveUpload = await drive.uploadPaymentProof({
      orderId,
      orderNumber: provisionalNumber,
      folderId: paymentProofsFolderId,
      fileName: input.proofFileName || 'payment-proof.jpg',
      mimeType: validatedMime,
      bytes: input.proofBytes,
    });
    driveUploadFileId = driveUpload.fileId;
    driveUploadFolderId = driveUpload.folderId;
  }

  // Execute optimistic atomic transaction with fresh read + updateTime preconditions
  const committedOrder = await runWithConcurrencyRetry(async () => {
    const existingAfterUpload = await store.getDoc<IdempotencyDoc>('idempotency_keys', idempDocId);
    if (existingAfterUpload) {
      const priorOrder = await store.getDoc<OrderDoc>('orders', existingAfterUpload.data.orderId);
      if (priorOrder) return { order: priorOrder.data, replayed: true };
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const dayKey = todayDateKey(now);

    const [freshProducts, freshOffers, freshCoupon, counterEntry, userEntry, dailyEntry] =
      await Promise.all([
        store.listDocs<ProductDoc>('products'),
        store.listDocs<OfferDoc>('offers'),
        input.couponCode?.trim()
          ? store.getDoc<CouponDoc>('coupons', input.couponCode.trim().toUpperCase())
          : Promise.resolve(null),
        store.getDoc<CounterDoc>('counters', 'orders'),
        store.getDoc<UserDoc>('users', input.customerUid),
        store.getDoc<AnalyticsDailyDoc>('analytics_daily', dayKey),
      ]);

    const productsById = new Map(freshProducts.map((p) => [p.data.productId || p.id, p]));
    const offersById = new Map(freshOffers.map((o) => [o.data.offerId || o.id, o]));

    const pricing = calculateTrustedOrderPricing({
      lines: input.lines,
      productsById,
      offersById,
      couponDoc: freshCoupon,
      requestedCouponCode: input.couponCode,
      governorate: input.shippingAddress.governorate,
      shippingZone: normalizedZone,
      settings,
      nowMs: now.getTime(),
    });

    const nextSeq = (counterEntry?.data.lastSeq ?? 10000) + 1;
    const orderNumber = `APX-${now.getUTCFullYear()}-${nextSeq}`;

    const writes: AtomicWriteOp[] = [];

    writes.push({
      type: 'set',
      collection: 'counters',
      id: 'orders',
      data: { lastSeq: nextSeq, updatedAt: nowIso },
      precondition: counterEntry?.updateTime
        ? { updateTime: counterEntry.updateTime }
        : { exists: false },
    });

    for (const [productId, unitsToReserve] of pricing.unitDeductionsByProductId.entries()) {
      const entry = productsById.get(productId);
      if (!entry) {
        throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'المنتج غير موجود.');
      }
      const prevStock = entry.data.stockQuantity;
      const newStock = prevStock - unitsToReserve;
      if (newStock < 0) {
        throw new ConcurrencyConflictError('نفذت الكمية المتاحة للتو، يرجى تحديث السلة.');
      }
      const updatedProduct: ProductDoc = {
        ...entry.data,
        stockQuantity: newStock,
        reservedQuantity: (entry.data.reservedQuantity ?? 0) + unitsToReserve,
        updatedAt: nowIso,
      };
      writes.push({
        type: 'set',
        collection: 'products',
        id: entry.id,
        data: updatedProduct as unknown as Record<string, unknown>,
        precondition: entry.updateTime ? { updateTime: entry.updateTime } : { exists: true },
      });

      const invLog: InventoryLogDoc = {
        logId: `inv-${crypto.randomUUID()}`,
        productId,
        orderId,
        changeDelta: -unitsToReserve,
        previousStock: prevStock,
        newStock,
        reason: 'ORDER_RESERVE',
        actorId: input.customerUid,
        note: `حجز مخزون عند تقديم الطلب ${orderNumber}`,
        timestamp: nowIso,
      };
      writes.push({
        type: 'set',
        collection: 'inventory_logs',
        id: invLog.logId,
        data: invLog as unknown as Record<string, unknown>,
        precondition: { exists: false },
      });
    }

    if (pricing.couponCode && freshCoupon) {
      const updatedCoupon: CouponDoc = {
        ...freshCoupon.data,
        usedCount: freshCoupon.data.usedCount + 1,
        updatedAt: nowIso,
      };
      writes.push({
        type: 'set',
        collection: 'coupons',
        id: freshCoupon.id,
        data: updatedCoupon as unknown as Record<string, unknown>,
        precondition: freshCoupon.updateTime
          ? { updateTime: freshCoupon.updateTime }
          : { exists: true },
      });
    }

    const initialPaymentStatus: PaymentStatus = isCod ? 'COD_PENDING' : 'PENDING_REVIEW';
    const initialNote = isCod
      ? 'تم تسجيل الطلب بنظام الدفع عند الاستلام — ستتواصل الإدارة عبر واتساب/الهاتف لتأكيد الشحن.'
      : 'تم رفع إثبات الدفع الإلكتروني بنجاح وهو قيد مراجعة الإدارة.';

    const orderDoc: OrderDoc = {
      orderId,
      orderNumber,
      customerId: input.customerUid,
      customerSnapshot: {
        name: userEntry?.data.name ?? input.customerName,
        email: input.customerEmail,
        phone: normalizedShippingPhone,
      },
      items: pricing.items,
      pricing: {
        subtotalEgp: pricing.subtotalEgp,
        offerSavingsEgp: pricing.offerSavingsEgp,
        couponCode: pricing.couponCode,
        couponDiscountEgp: pricing.couponDiscountEgp,
        shippingFeeEgp: pricing.shippingFeeEgp,
        totalEgp: pricing.totalEgp,
      },
      paymentType,
      paymentMethod: input.paymentMethod,
      paymentStatus: initialPaymentStatus,
      orderStatus: 'PENDING',
      senderPhone: normalizedSenderPhone,
      targetAccountNumber,
      paymentId,
      shippingAddress: {
        ...input.shippingAddress,
        shippingZone: normalizedZone,
        phone: normalizedShippingPhone,
      },
      trackingInfo: {
        carrier: null,
        trackingNumber: null,
        estimatedDeliveryDays: settings.estimatedDeliveryAr,
      },
      statusTimeline: [
        {
          fromStatus: null,
          toStatus: 'PENDING',
          actorId: input.customerUid,
          actorRole: 'CUSTOMER',
          note: initialNote,
          timestamp: nowIso,
        },
      ],
      rejectionReason: null,
      createdAt: nowIso,
      confirmedAt: null,
      confirmedBy: null,
      updatedAt: nowIso,
    };
    writes.push({
      type: 'set',
      collection: 'orders',
      id: orderId,
      data: orderDoc as unknown as Record<string, unknown>,
      precondition: { exists: false },
    });

    const paymentDoc: PaymentDoc = {
      paymentId,
      orderId,
      orderNumber,
      customerId: input.customerUid,
      method: input.paymentMethod,
      amountEgp: pricing.totalEgp,
      targetAccountNumber,
      senderPhone: normalizedSenderPhone,
      proofFileId: driveUploadFileId,
      proofFolderId: driveUploadFolderId,
      proofMimeType: validatedMime,
      proofSizeBytes: validatedSize,
      status: initialPaymentStatus,
      reviewedBy: null,
      reviewedAt: null,
      rejectionReason: null,
      internalNotes: null,
      createdAt: nowIso,
    };
    writes.push({
      type: 'set',
      collection: 'payments',
      id: paymentId,
      data: paymentDoc as unknown as Record<string, unknown>,
      precondition: { exists: false },
    });

    const notificationDoc: NotificationDoc = {
      notificationId: `notif-${crypto.randomUUID()}`,
      customerId: input.customerUid,
      orderId,
      orderNumber,
      type: 'ORDER_SUBMITTED',
      titleAr: `تم استلام الطلب ${orderNumber}`,
      bodyAr: isCod
        ? 'طلبك (الدفع عند الاستلام) تحت المراجعة، وستتواصل معك الإدارة عبر واتساب للتأكيد قبل الشحن.'
        : 'طلبك تحت المراجعة، وسيتم إشعارك بمجرد مراجعة الدفع.',
      isRead: false,
      createdAt: nowIso,
    };
    writes.push({
      type: 'set',
      collection: 'notifications',
      id: notificationDoc.notificationId,
      data: notificationDoc as unknown as Record<string, unknown>,
      precondition: { exists: false },
    });

    if (userEntry) {
      const updatedUser: UserDoc = {
        ...userEntry.data,
        stats: {
          ...userEntry.data.stats,
          orderCount: (userEntry.data.stats?.orderCount ?? 0) + 1,
        },
        updatedAt: nowIso,
      };
      writes.push({
        type: 'set',
        collection: 'users',
        id: userEntry.id,
        data: updatedUser as unknown as Record<string, unknown>,
        precondition: userEntry.updateTime
          ? { updateTime: userEntry.updateTime }
          : { exists: true },
      });
    }

    const currentDaily = dailyEntry?.data ?? emptyDailyAnalytics(dayKey);
    const updatedDaily: AnalyticsDailyDoc = {
      ...currentDaily,
      ordersSubmittedCount: currentDaily.ordersSubmittedCount + 1,
      grossSubmittedValueEgp: currentDaily.grossSubmittedValueEgp + pricing.totalEgp,
      paymentMethodCounts: {
        ...currentDaily.paymentMethodCounts,
        [input.paymentMethod]: (currentDaily.paymentMethodCounts?.[input.paymentMethod] ?? 0) + 1,
      },
    };
    writes.push({
      type: 'set',
      collection: 'analytics_daily',
      id: dayKey,
      data: updatedDaily as unknown as Record<string, unknown>,
      precondition: dailyEntry?.updateTime
        ? { updateTime: dailyEntry.updateTime }
        : { exists: false },
    });

    const idempDoc: IdempotencyDoc = {
      key: idempDocId,
      customerId: input.customerUid,
      orderId,
      orderNumber,
      createdAt: nowIso,
    };
    writes.push({
      type: 'set',
      collection: 'idempotency_keys',
      id: idempDocId,
      data: idempDoc as unknown as Record<string, unknown>,
      precondition: { exists: false },
    });

    await store.commit(writes);
    return { order: orderDoc, replayed: false };
  });

  if (!committedOrder.replayed && drive.logOrderToSheet) {
    const o = committedOrder.order;
    await drive.logOrderToSheet({
      orderNumber: o.orderNumber,
      createdAt: o.createdAt,
      customerName: o.customerSnapshot.name,
      phone: o.shippingAddress.phone,
      governorate: o.shippingAddress.governorate,
      shippingZoneLabel: getShippingZoneLabelAr(
        o.shippingAddress.governorate,
        o.shippingAddress.shippingZone,
      ),
      shippingFeeEgp: o.pricing.shippingFeeEgp,
      paymentTypeLabel: o.paymentType === 'COD' ? 'الدفع عند الاستلام' : 'دفع إلكتروني',
      paymentMethod: o.paymentMethod,
      totalEgp: o.pricing.totalEgp,
      orderStatus: o.orderStatus,
    });
  }

  return committedOrder;
}

export async function confirmOrderPayment(
  store: FirestoreStore,
  input: {
    orderId: string;
    adminUid: string;
    adminEmail: string;
    internalNotes?: string;
  },
): Promise<OrderDoc> {
  return runWithConcurrencyRetry(async () => {
    const orderEntry = await store.getDoc<OrderDoc>('orders', input.orderId);
    if (!orderEntry) {
      throw new ApiError(404, 'ORDER_NOT_FOUND', 'الطلب غير موجود.');
    }
    const order = orderEntry.data;
    if (order.orderStatus !== 'PENDING') {
      throw new ApiError(
        400,
        'INVALID_ORDER_TRANSITION',
        `لا يمكن تأكيد طلب في حالة ${order.orderStatus}.`,
      );
    }

    const isCod = order.paymentMethod === 'COD' || order.paymentType === 'COD';
    const now = new Date();
    const nowIso = now.toISOString();
    const dayKey = todayDateKey(now);

    const [paymentEntry, userEntry, dailyEntry, ...productEntries] = await Promise.all([
      store.getDoc<PaymentDoc>('payments', order.paymentId),
      store.getDoc<UserDoc>('users', order.customerId),
      store.getDoc<AnalyticsDailyDoc>('analytics_daily', dayKey),
      ...Array.from(aggregateOrderUnitsByProduct(order).keys()).map((pid) =>
        store.getDoc<ProductDoc>('products', pid),
      ),
    ]);

    const productUnits = aggregateOrderUnitsByProduct(order);
    const writes: AtomicWriteOp[] = [];

    // Move reserved inventory to committed sales on order confirmation
    for (const pEntry of productEntries) {
      if (!pEntry) continue;
      const units = productUnits.get(pEntry.data.productId || pEntry.id) ?? 0;
      const updatedProduct: ProductDoc = {
        ...pEntry.data,
        reservedQuantity: Math.max(0, (pEntry.data.reservedQuantity ?? 0) - units),
        soldCount: (pEntry.data.soldCount ?? 0) + units,
        updatedAt: nowIso,
      };
      writes.push({
        type: 'set',
        collection: 'products',
        id: pEntry.id,
        data: updatedProduct as unknown as Record<string, unknown>,
        precondition: pEntry.updateTime ? { updateTime: pEntry.updateTime } : { exists: true },
      });
    }

    const nextPaymentStatus: PaymentStatus = isCod ? 'COD_PENDING' : 'VERIFIED';
    const updatedOrder: OrderDoc = {
      ...order,
      paymentStatus: nextPaymentStatus,
      orderStatus: 'CONFIRMED',
      confirmedAt: nowIso,
      confirmedBy: input.adminUid,
      updatedAt: nowIso,
      statusTimeline: [
        ...order.statusTimeline,
        {
          fromStatus: 'PENDING',
          toStatus: 'CONFIRMED',
          actorId: input.adminUid,
          actorRole: 'ADMIN',
          note: isCod
            ? 'تم التواصل مع العميل وتأكيد طلب الدفع عند الاستلام.'
            : 'تمت مراجعة وتأكيد الدفع الإلكتروني من الإدارة.',
          timestamp: nowIso,
        },
      ],
    };
    writes.push({
      type: 'set',
      collection: 'orders',
      id: orderEntry.id,
      data: updatedOrder as unknown as Record<string, unknown>,
      precondition: orderEntry.updateTime
        ? { updateTime: orderEntry.updateTime }
        : { exists: true },
    });

    if (paymentEntry) {
      const updatedPayment: PaymentDoc = {
        ...paymentEntry.data,
        status: nextPaymentStatus,
        reviewedBy: input.adminUid,
        reviewedAt: nowIso,
        internalNotes: input.internalNotes?.trim() || null,
      };
      writes.push({
        type: 'set',
        collection: 'payments',
        id: paymentEntry.id,
        data: updatedPayment as unknown as Record<string, unknown>,
        precondition: paymentEntry.updateTime
          ? { updateTime: paymentEntry.updateTime }
          : { exists: true },
      });
    }

    // COD cash revenue is accounted for upon delivery (COD_COLLECTED); prepaid transfers count immediately.
    if (userEntry && !isCod) {
      const updatedUser: UserDoc = {
        ...userEntry.data,
        stats: {
          ...userEntry.data.stats,
          totalConfirmedSpentEgp:
            (userEntry.data.stats?.totalConfirmedSpentEgp ?? 0) + order.pricing.totalEgp,
        },
        updatedAt: nowIso,
      };
      writes.push({
        type: 'set',
        collection: 'users',
        id: userEntry.id,
        data: updatedUser as unknown as Record<string, unknown>,
        precondition: userEntry.updateTime
          ? { updateTime: userEntry.updateTime }
          : { exists: true },
      });
    }

    const currentDaily = dailyEntry?.data ?? emptyDailyAnalytics(dayKey);
    const updatedProductUnits = { ...currentDaily.productUnitsConfirmed };
    for (const [pid, qty] of productUnits.entries()) {
      updatedProductUnits[pid] = (updatedProductUnits[pid] ?? 0) + qty;
    }
    const updatedDaily: AnalyticsDailyDoc = {
      ...currentDaily,
      ordersConfirmedCount: currentDaily.ordersConfirmedCount + 1,
      confirmedRevenueEgp: currentDaily.confirmedRevenueEgp + (isCod ? 0 : order.pricing.totalEgp),
      productUnitsConfirmed: updatedProductUnits,
    };
    writes.push({
      type: 'set',
      collection: 'analytics_daily',
      id: dayKey,
      data: updatedDaily as unknown as Record<string, unknown>,
      precondition: dailyEntry?.updateTime
        ? { updateTime: dailyEntry.updateTime }
        : { exists: false },
    });

    const notificationDoc: NotificationDoc = {
      notificationId: `notif-${crypto.randomUUID()}`,
      customerId: order.customerId,
      orderId: order.orderId,
      orderNumber: order.orderNumber,
      type: 'PAYMENT_CONFIRMED',
      titleAr: isCod
        ? `تم تأكيد الطلب ${order.orderNumber}`
        : `تم تأكيد الدفع للطلب ${order.orderNumber}`,
      bodyAr: isCod
        ? 'تم تأكيد طلبك بعد التواصل معك وجاري الآن تجهيزه للشحن.'
        : 'تمت مراجعة وتأكيد تحويلك بنجاح، وجاري الآن تجهيز شحنتك.',
      isRead: false,
      createdAt: nowIso,
    };
    writes.push({
      type: 'set',
      collection: 'notifications',
      id: notificationDoc.notificationId,
      data: notificationDoc as unknown as Record<string, unknown>,
      precondition: { exists: false },
    });

    const activityLog: ActivityLogDoc = {
      logId: `act-${crypto.randomUUID()}`,
      adminId: input.adminUid,
      adminEmail: input.adminEmail,
      action: isCod ? 'CONFIRM_COD_ORDER' : 'CONFIRM_ORDER_PAYMENT',
      entityType: 'order',
      entityId: order.orderId,
      previousValue: { orderStatus: order.orderStatus, paymentStatus: order.paymentStatus },
      newValue: { orderStatus: 'CONFIRMED', paymentStatus: nextPaymentStatus },
      timestamp: nowIso,
    };
    writes.push({
      type: 'set',
      collection: 'activity_logs',
      id: activityLog.logId,
      data: activityLog as unknown as Record<string, unknown>,
      precondition: { exists: false },
    });

    await store.commit(writes);
    return updatedOrder;
  });
}

async function releaseReservedOrActiveStock(
  store: FirestoreStore,
  order: OrderDoc,
  reason: 'ORDER_REJECT_RELEASE' | 'ORDER_CANCEL_RELEASE',
  actorId: string,
  nowIso: string,
): Promise<AtomicWriteOp[]> {
  const wasStillPending = order.orderStatus === 'PENDING';
  const unitsByProduct = aggregateOrderUnitsByProduct(order);
  const productEntries = await Promise.all(
    Array.from(unitsByProduct.keys()).map((pid) => store.getDoc<ProductDoc>('products', pid)),
  );
  const writes: AtomicWriteOp[] = [];

  for (const pEntry of productEntries) {
    if (!pEntry) continue;
    const pid = pEntry.data.productId || pEntry.id;
    const restoreUnits = unitsByProduct.get(pid) ?? 0;
    const prevStock = pEntry.data.stockQuantity;
    const newStock = prevStock + restoreUnits;

    const updatedProduct: ProductDoc = {
      ...pEntry.data,
      stockQuantity: newStock,
      reservedQuantity: wasStillPending
        ? Math.max(0, (pEntry.data.reservedQuantity ?? 0) - restoreUnits)
        : (pEntry.data.reservedQuantity ?? 0),
      soldCount: wasStillPending
        ? (pEntry.data.soldCount ?? 0)
        : Math.max(0, (pEntry.data.soldCount ?? 0) - restoreUnits),
      updatedAt: nowIso,
    };
    writes.push({
      type: 'set',
      collection: 'products',
      id: pEntry.id,
      data: updatedProduct as unknown as Record<string, unknown>,
      precondition: pEntry.updateTime ? { updateTime: pEntry.updateTime } : { exists: true },
    });

    const invLog: InventoryLogDoc = {
      logId: `inv-${crypto.randomUUID()}`,
      productId: pid,
      orderId: order.orderId,
      changeDelta: restoreUnits,
      previousStock: prevStock,
      newStock,
      reason,
      actorId,
      note: `إرجاع مخزون الطلب ${order.orderNumber}`,
      timestamp: nowIso,
    };
    writes.push({
      type: 'set',
      collection: 'inventory_logs',
      id: invLog.logId,
      data: invLog as unknown as Record<string, unknown>,
      precondition: { exists: false },
    });
  }

  return writes;
}

export async function rejectOrderPayment(
  store: FirestoreStore,
  input: {
    orderId: string;
    adminUid: string;
    adminEmail: string;
    rejectionReason: string;
    internalNotes?: string;
  },
): Promise<OrderDoc> {
  return runWithConcurrencyRetry(async () => {
    const orderEntry = await store.getDoc<OrderDoc>('orders', input.orderId);
    if (!orderEntry) {
      throw new ApiError(404, 'ORDER_NOT_FOUND', 'الطلب غير موجود.');
    }
    const order = orderEntry.data;
    if (order.orderStatus !== 'PENDING') {
      throw new ApiError(
        400,
        'INVALID_ORDER_TRANSITION',
        `لا يمكن رفض طلب في حالة ${order.orderStatus}.`,
      );
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const dayKey = todayDateKey(now);

    const [paymentEntry, dailyEntry, stockRestoreWrites] = await Promise.all([
      store.getDoc<PaymentDoc>('payments', order.paymentId),
      store.getDoc<AnalyticsDailyDoc>('analytics_daily', dayKey),
      releaseReservedOrActiveStock(store, order, 'ORDER_REJECT_RELEASE', input.adminUid, nowIso),
    ]);

    const writes: AtomicWriteOp[] = [...stockRestoreWrites];

    const updatedOrder: OrderDoc = {
      ...order,
      paymentStatus: 'REJECTED',
      orderStatus: 'REJECTED',
      rejectionReason: input.rejectionReason.trim(),
      updatedAt: nowIso,
      statusTimeline: [
        ...order.statusTimeline,
        {
          fromStatus: 'PENDING',
          toStatus: 'REJECTED',
          actorId: input.adminUid,
          actorRole: 'ADMIN',
          note: input.rejectionReason.trim(),
          timestamp: nowIso,
        },
      ],
    };
    writes.push({
      type: 'set',
      collection: 'orders',
      id: orderEntry.id,
      data: updatedOrder as unknown as Record<string, unknown>,
      precondition: orderEntry.updateTime
        ? { updateTime: orderEntry.updateTime }
        : { exists: true },
    });

    if (paymentEntry) {
      const updatedPayment: PaymentDoc = {
        ...paymentEntry.data,
        status: 'REJECTED',
        reviewedBy: input.adminUid,
        reviewedAt: nowIso,
        rejectionReason: input.rejectionReason.trim(),
        internalNotes: input.internalNotes?.trim() || null,
      };
      writes.push({
        type: 'set',
        collection: 'payments',
        id: paymentEntry.id,
        data: updatedPayment as unknown as Record<string, unknown>,
        precondition: paymentEntry.updateTime
          ? { updateTime: paymentEntry.updateTime }
          : { exists: true },
      });
    }

    const currentDaily = dailyEntry?.data ?? emptyDailyAnalytics(dayKey);
    const updatedDaily: AnalyticsDailyDoc = {
      ...currentDaily,
      ordersRejectedCount: currentDaily.ordersRejectedCount + 1,
    };
    writes.push({
      type: 'set',
      collection: 'analytics_daily',
      id: dayKey,
      data: updatedDaily as unknown as Record<string, unknown>,
      precondition: dailyEntry?.updateTime
        ? { updateTime: dailyEntry.updateTime }
        : { exists: false },
    });

    const notificationDoc: NotificationDoc = {
      notificationId: `notif-${crypto.randomUUID()}`,
      customerId: order.customerId,
      orderId: order.orderId,
      orderNumber: order.orderNumber,
      type: 'PAYMENT_REJECTED',
      titleAr: `لم يتم قبول الطلب ${order.orderNumber}`,
      bodyAr: `السبب: ${input.rejectionReason.trim()}`,
      isRead: false,
      createdAt: nowIso,
    };
    writes.push({
      type: 'set',
      collection: 'notifications',
      id: notificationDoc.notificationId,
      data: notificationDoc as unknown as Record<string, unknown>,
      precondition: { exists: false },
    });

    const activityLog: ActivityLogDoc = {
      logId: `act-${crypto.randomUUID()}`,
      adminId: input.adminUid,
      adminEmail: input.adminEmail,
      action: 'REJECT_ORDER_PAYMENT',
      entityType: 'order',
      entityId: order.orderId,
      previousValue: { orderStatus: order.orderStatus },
      newValue: { orderStatus: 'REJECTED', rejectionReason: input.rejectionReason.trim() },
      timestamp: nowIso,
    };
    writes.push({
      type: 'set',
      collection: 'activity_logs',
      id: activityLog.logId,
      data: activityLog as unknown as Record<string, unknown>,
      precondition: { exists: false },
    });

    await store.commit(writes);
    return updatedOrder;
  });
}

export async function updateOrderStatusByAdmin(
  store: FirestoreStore,
  input: {
    orderId: string;
    adminUid: string;
    adminEmail: string;
    toStatus: OrderStatus;
    note?: string;
    carrier?: string;
    trackingNumber?: string;
  },
): Promise<OrderDoc> {
  return runWithConcurrencyRetry(async () => {
    const orderEntry: StoredDoc<OrderDoc> | null = await store.getDoc<OrderDoc>(
      'orders',
      input.orderId,
    );
    if (!orderEntry) {
      throw new ApiError(404, 'ORDER_NOT_FOUND', 'الطلب غير موجود.');
    }
    const order = orderEntry.data;
    const allowedNext = VALID_ADMIN_TRANSITIONS[order.orderStatus] ?? [];
    if (!allowedNext.includes(input.toStatus)) {
      throw new ApiError(
        400,
        'INVALID_ORDER_TRANSITION',
        `لا يمكن الانتقال من ${order.orderStatus} إلى ${input.toStatus}.`,
      );
    }

    const isCod = order.paymentMethod === 'COD' || order.paymentType === 'COD';
    const now = new Date();
    const nowIso = now.toISOString();
    const dayKey = todayDateKey(now);
    const writes: AtomicWriteOp[] = [];

    if (input.toStatus === 'CANCELLED') {
      const restoreWrites = await releaseReservedOrActiveStock(
        store,
        order,
        'ORDER_CANCEL_RELEASE',
        input.adminUid,
        nowIso,
      );
      writes.push(...restoreWrites);
    }

    let updatedPaymentStatus = order.paymentStatus;
    if (input.toStatus === 'DELIVERED') {
      const [dailyEntry, paymentEntry, userEntry] = await Promise.all([
        store.getDoc<AnalyticsDailyDoc>('analytics_daily', dayKey),
        store.getDoc<PaymentDoc>('payments', order.paymentId),
        store.getDoc<UserDoc>('users', order.customerId),
      ]);
      const currentDaily = dailyEntry?.data ?? emptyDailyAnalytics(dayKey);
      const codNewlyCollected = isCod && order.paymentStatus === 'COD_PENDING';
      if (codNewlyCollected) {
        updatedPaymentStatus = 'COD_COLLECTED';
      }

      const updatedDaily: AnalyticsDailyDoc = {
        ...currentDaily,
        ordersDeliveredCount: currentDaily.ordersDeliveredCount + 1,
        confirmedRevenueEgp:
          currentDaily.confirmedRevenueEgp + (codNewlyCollected ? order.pricing.totalEgp : 0),
      };
      writes.push({
        type: 'set',
        collection: 'analytics_daily',
        id: dayKey,
        data: updatedDaily as unknown as Record<string, unknown>,
        precondition: dailyEntry?.updateTime
          ? { updateTime: dailyEntry.updateTime }
          : { exists: false },
      });

      if (codNewlyCollected && paymentEntry) {
        const updatedPayment: PaymentDoc = {
          ...paymentEntry.data,
          status: 'COD_COLLECTED',
          reviewedBy: input.adminUid,
          reviewedAt: nowIso,
        };
        writes.push({
          type: 'set',
          collection: 'payments',
          id: paymentEntry.id,
          data: updatedPayment as unknown as Record<string, unknown>,
          precondition: paymentEntry.updateTime
            ? { updateTime: paymentEntry.updateTime }
            : { exists: true },
        });
      }

      if (codNewlyCollected && userEntry) {
        const updatedUser: UserDoc = {
          ...userEntry.data,
          stats: {
            ...userEntry.data.stats,
            totalConfirmedSpentEgp:
              (userEntry.data.stats?.totalConfirmedSpentEgp ?? 0) + order.pricing.totalEgp,
          },
          updatedAt: nowIso,
        };
        writes.push({
          type: 'set',
          collection: 'users',
          id: userEntry.id,
          data: updatedUser as unknown as Record<string, unknown>,
          precondition: userEntry.updateTime
            ? { updateTime: userEntry.updateTime }
            : { exists: true },
        });
      }
    }

    const updatedOrder: OrderDoc = {
      ...order,
      paymentStatus: updatedPaymentStatus,
      orderStatus: input.toStatus,
      updatedAt: nowIso,
      trackingInfo: {
        carrier: input.carrier?.trim() || order.trackingInfo.carrier,
        trackingNumber: input.trackingNumber?.trim() || order.trackingInfo.trackingNumber,
        estimatedDeliveryDays: order.trackingInfo.estimatedDeliveryDays,
      },
      statusTimeline: [
        ...order.statusTimeline,
        {
          fromStatus: order.orderStatus,
          toStatus: input.toStatus,
          actorId: input.adminUid,
          actorRole: 'ADMIN',
          note: input.note?.trim() || null,
          timestamp: nowIso,
        },
      ],
    };

    writes.push({
      type: 'set',
      collection: 'orders',
      id: orderEntry.id,
      data: updatedOrder as unknown as Record<string, unknown>,
      precondition: orderEntry.updateTime
        ? { updateTime: orderEntry.updateTime }
        : { exists: true },
    });

    const statusLabelAr: Record<string, string> = {
      PENDING: 'قيد المراجعة',
      CONFIRMED: 'تم تأكيد الطلب',
      PROCESSING: 'قيد التجهيز والتحضير',
      SHIPPED: 'تم شحن الطلب مع شركة الشحن',
      DELIVERED: 'تم تسليم الطلب بنجاح',
      REJECTED: 'تم رفض الطلب',
      CANCELLED: 'تم إلغاء الطلب',
    };
    const readableStatus = statusLabelAr[input.toStatus] ?? input.toStatus;

    const notificationDoc: NotificationDoc = {
      notificationId: `notif-${crypto.randomUUID()}`,
      customerId: order.customerId,
      orderId: order.orderId,
      orderNumber: order.orderNumber,
      type: 'ORDER_STATUS_UPDATED',
      titleAr: `تحديث حالة الطلب ${order.orderNumber}`,
      bodyAr: `أصبحت حالة طلبك الآن: ${readableStatus}${input.trackingNumber ? ` — رقم التتبع: ${input.trackingNumber}` : ''}`,
      isRead: false,
      createdAt: nowIso,
    };
    writes.push({
      type: 'set',
      collection: 'notifications',
      id: notificationDoc.notificationId,
      data: notificationDoc as unknown as Record<string, unknown>,
      precondition: { exists: false },
    });

    const activityLog: ActivityLogDoc = {
      logId: `act-${crypto.randomUUID()}`,
      adminId: input.adminUid,
      adminEmail: input.adminEmail,
      action: 'UPDATE_ORDER_STATUS',
      entityType: 'order',
      entityId: order.orderId,
      previousValue: { orderStatus: order.orderStatus, paymentStatus: order.paymentStatus },
      newValue: {
        orderStatus: input.toStatus,
        paymentStatus: updatedPaymentStatus,
        trackingNumber: input.trackingNumber ?? null,
      },
      timestamp: nowIso,
    };
    writes.push({
      type: 'set',
      collection: 'activity_logs',
      id: activityLog.logId,
      data: activityLog as unknown as Record<string, unknown>,
      precondition: { exists: false },
    });

    await store.commit(writes);
    return updatedOrder;
  });
}

/**
 * Permanently deletes an order and its linked payment/notifications, restoring reserved/active stock
 * and adjusting daily analytics + customer stats safely inside an atomic commit.
 */
export async function deleteOrderByAdmin(
  store: FirestoreStore,
  input: { orderId: string; adminUid: string; adminEmail: string },
): Promise<{ deletedOrderId: string; orderNumber: string }> {
  return runWithConcurrencyRetry(async () => {
    const orderEntry = await store.getDoc<OrderDoc>('orders', input.orderId);
    if (!orderEntry) {
      throw new ApiError(404, 'ORDER_NOT_FOUND', 'الطلب غير موجود.');
    }
    const order = orderEntry.data;
    const nowIso = new Date().toISOString();
    const orderDayKey = todayDateKey(new Date(order.createdAt || nowIso));
    const confirmedDayKey = order.confirmedAt
      ? todayDateKey(new Date(order.confirmedAt))
      : orderDayKey;
    const isCod = order.paymentMethod === 'COD' || order.paymentType === 'COD';

    const shouldRestoreStock =
      order.orderStatus === 'PENDING' ||
      order.orderStatus === 'CONFIRMED' ||
      order.orderStatus === 'PROCESSING' ||
      order.orderStatus === 'SHIPPED';

    const [paymentEntry, userEntry, submittedDailyEntry, confirmedDailyEntry, allNotifications] =
      await Promise.all([
        store.getDoc<PaymentDoc>('payments', order.paymentId),
        store.getDoc<UserDoc>('users', order.customerId),
        store.getDoc<AnalyticsDailyDoc>('analytics_daily', orderDayKey),
        confirmedDayKey !== orderDayKey
          ? store.getDoc<AnalyticsDailyDoc>('analytics_daily', confirmedDayKey)
          : Promise.resolve(null),
        store.listDocs<NotificationDoc>('notifications'),
      ]);

    const writes: AtomicWriteOp[] = [];
    if (shouldRestoreStock) {
      const stockRestoreWrites = await releaseReservedOrActiveStock(
        store,
        order,
        'ORDER_CANCEL_RELEASE',
        input.adminUid,
        nowIso,
      );
      writes.push(...stockRestoreWrites);
    }

    writes.push({
      type: 'delete',
      collection: 'orders',
      id: orderEntry.id,
      precondition: orderEntry.updateTime
        ? { updateTime: orderEntry.updateTime }
        : { exists: true },
    });

    if (paymentEntry) {
      writes.push({
        type: 'delete',
        collection: 'payments',
        id: paymentEntry.id,
      });
    }

    for (const notif of allNotifications) {
      if (notif.data.orderId === order.orderId) {
        writes.push({
          type: 'delete',
          collection: 'notifications',
          id: notif.id,
        });
      }
    }

    const wasConfirmed = Boolean(order.confirmedAt);
    const revenueWasCounted = wasConfirmed && (!isCod || order.paymentStatus === 'COD_COLLECTED');

    if (userEntry) {
      const updatedUser: UserDoc = {
        ...userEntry.data,
        stats: {
          orderCount: Math.max(0, (userEntry.data.stats?.orderCount ?? 0) - 1),
          totalConfirmedSpentEgp: revenueWasCounted
            ? Math.max(
                0,
                (userEntry.data.stats?.totalConfirmedSpentEgp ?? 0) - order.pricing.totalEgp,
              )
            : (userEntry.data.stats?.totalConfirmedSpentEgp ?? 0),
        },
        updatedAt: nowIso,
      };
      writes.push({
        type: 'set',
        collection: 'users',
        id: userEntry.id,
        data: updatedUser as unknown as Record<string, unknown>,
        precondition: userEntry.updateTime
          ? { updateTime: userEntry.updateTime }
          : { exists: true },
      });
    }

    if (submittedDailyEntry) {
      const sameDayConfirmed = confirmedDayKey === orderDayKey;
      const d = submittedDailyEntry.data;
      const updatedDaily: AnalyticsDailyDoc = {
        ...d,
        ordersSubmittedCount: Math.max(0, d.ordersSubmittedCount - 1),
        grossSubmittedValueEgp: Math.max(0, d.grossSubmittedValueEgp - order.pricing.totalEgp),
        ordersConfirmedCount:
          sameDayConfirmed && wasConfirmed
            ? Math.max(0, d.ordersConfirmedCount - 1)
            : d.ordersConfirmedCount,
        ordersDeliveredCount:
          sameDayConfirmed && order.orderStatus === 'DELIVERED'
            ? Math.max(0, d.ordersDeliveredCount - 1)
            : d.ordersDeliveredCount,
        confirmedRevenueEgp:
          sameDayConfirmed && revenueWasCounted
            ? Math.max(0, d.confirmedRevenueEgp - order.pricing.totalEgp)
            : d.confirmedRevenueEgp,
      };
      writes.push({
        type: 'set',
        collection: 'analytics_daily',
        id: submittedDailyEntry.id,
        data: updatedDaily as unknown as Record<string, unknown>,
        precondition: submittedDailyEntry.updateTime
          ? { updateTime: submittedDailyEntry.updateTime }
          : { exists: true },
      });
    }

    if (
      confirmedDailyEntry &&
      confirmedDayKey !== orderDayKey &&
      (wasConfirmed || revenueWasCounted)
    ) {
      const c = confirmedDailyEntry.data;
      const updatedConfirmedDaily: AnalyticsDailyDoc = {
        ...c,
        ordersConfirmedCount: wasConfirmed
          ? Math.max(0, c.ordersConfirmedCount - 1)
          : c.ordersConfirmedCount,
        ordersDeliveredCount:
          order.orderStatus === 'DELIVERED'
            ? Math.max(0, c.ordersDeliveredCount - 1)
            : c.ordersDeliveredCount,
        confirmedRevenueEgp: revenueWasCounted
          ? Math.max(0, c.confirmedRevenueEgp - order.pricing.totalEgp)
          : c.confirmedRevenueEgp,
      };
      writes.push({
        type: 'set',
        collection: 'analytics_daily',
        id: confirmedDailyEntry.id,
        data: updatedConfirmedDaily as unknown as Record<string, unknown>,
        precondition: confirmedDailyEntry.updateTime
          ? { updateTime: confirmedDailyEntry.updateTime }
          : { exists: true },
      });
    }

    const activityLog: ActivityLogDoc = {
      logId: `act-${crypto.randomUUID()}`,
      adminId: input.adminUid,
      adminEmail: input.adminEmail,
      action: 'DELETE_ORDER',
      entityType: 'order',
      entityId: order.orderId,
      previousValue: {
        orderNumber: order.orderNumber,
        orderStatus: order.orderStatus,
        totalEgp: order.pricing.totalEgp,
      },
      newValue: null,
      timestamp: nowIso,
    };
    writes.push({
      type: 'set',
      collection: 'activity_logs',
      id: activityLog.logId,
      data: activityLog as unknown as Record<string, unknown>,
      precondition: { exists: false },
    });

    await store.commit(writes);
    return { deletedOrderId: order.orderId, orderNumber: order.orderNumber };
  });
}
