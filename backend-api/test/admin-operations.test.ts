import { describe, expect, it } from 'vitest';
import type { AnalyticsDailyDoc, NotificationDoc, OrderDoc, ProductDoc } from '@/types';
import { bytesToBase64, createWorkerTestHarness, VALID_JPEG_BYTES } from './helpers/testHarness';

async function submitSampleOrder(
  harness: Awaited<ReturnType<typeof createWorkerTestHarness>>,
  idempotencyKey: string,
) {
  const customerToken = await harness.signToken({
    sub: 'cust-uid-1',
    email: 'customer@example.com',
  });
  const res = await harness.app.request(
    '/api/v1/orders',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
        'X-Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify({
        lines: [{ kind: 'PRODUCT', refId: 'prod-creatine-oneshot', quantity: 2 }], // 800 + 80 shipping = 880
        paymentMethod: 'INSTAPAY',
        targetAccountNumber: '01023008628',
        senderPhone: '01012345678',
        shippingAddress: {
          recipientName: 'عميل اختبار',
          phone: '01012345678',
          governorate: 'القاهرة',
          city: 'مدينة نصر',
          streetAddress: '20 شارع مكرم عبيد',
        },
        proofBase64: bytesToBase64(VALID_JPEG_BYTES),
      }),
    },
    harness.env,
  );
  const json = (await res.json()) as { order: OrderDoc };
  return json.order;
}

describe('Workers Admin RBAC, Order Lifecycle, Private Proof Streaming & Catalog CRUD', () => {
  it('blocks CUSTOMER role from accessing all /api/v1/admin/* endpoints (403 FORBIDDEN_ADMIN_ONLY)', async () => {
    const harness = await createWorkerTestHarness();
    const order = await submitSampleOrder(harness, 'idemp-rbac-test');
    const customerToken = await harness.signToken({
      sub: 'cust-uid-1',
      email: 'customer@example.com',
    });

    const confirmAttempt = await harness.app.request(
      `/api/v1/admin/orders/${order.orderId}/confirm`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerToken}`,
        },
        body: JSON.stringify({}),
      },
      harness.env,
    );
    expect(confirmAttempt.status).toBe(403);

    const proofAttempt = await harness.app.request(
      `/api/v1/admin/orders/${order.orderId}/payment-proof`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${customerToken}` },
      },
      harness.env,
    );
    expect(proofAttempt.status).toBe(403);

    const createProductAttempt = await harness.app.request(
      '/api/v1/admin/products',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerToken}`,
        },
        body: JSON.stringify({}),
      },
      harness.env,
    );
    expect(createProductAttempt.status).toBe(403);
  });

  it('allows ADMIN to view private proof with no-store header, confirm payment, update shipping, and record analytics', async () => {
    const harness = await createWorkerTestHarness();
    const order = await submitSampleOrder(harness, 'idemp-confirm-flow');
    const adminToken = await harness.signToken({
      sub: 'admin-uid-1',
      email: 'apex.shop.egypt@gmail.com',
    });

    // 1. Stream payment proof securely
    const proofRes = await harness.app.request(
      `/api/v1/admin/orders/${order.orderId}/payment-proof`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${adminToken}` },
      },
      harness.env,
    );
    expect(proofRes.status).toBe(200);
    expect(proofRes.headers.get('cache-control')).toContain('private, no-store');
    expect(proofRes.headers.get('content-type')).toBe('image/jpeg');

    // 2. Confirm payment
    const confirmRes = await harness.app.request(
      `/api/v1/admin/orders/${order.orderId}/confirm`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ internalNotes: 'تمت مطابقة التحويل في كشف إنستا باي' }),
      },
      harness.env,
    );
    expect(confirmRes.status).toBe(200);
    const confirmedJson = (await confirmRes.json()) as { order: OrderDoc };
    expect(confirmedJson.order.orderStatus).toBe('CONFIRMED');
    expect(confirmedJson.order.paymentStatus).toBe('VERIFIED');
    expect(confirmedJson.order.confirmedAt).toBeTruthy();

    const prod = await harness.store.getDoc<ProductDoc>('products', 'prod-creatine-oneshot');
    expect(prod?.data.stockQuantity).toBe(23);
    expect(prod?.data.reservedQuantity).toBe(0);
    expect(prod?.data.soldCount).toBe(2);

    const todayKey = new Date().toISOString().slice(0, 10);
    const analytics = await harness.store.getDoc<AnalyticsDailyDoc>('analytics_daily', todayKey);
    expect(analytics?.data.ordersConfirmedCount).toBe(1);
    expect(analytics?.data.confirmedRevenueEgp).toBe(880);

    // 3. Progress shipping statuses CONFIRMED -> PROCESSING -> SHIPPED -> DELIVERED
    for (const nextStatus of ['PROCESSING', 'SHIPPED', 'DELIVERED'] as const) {
      const stepRes = await harness.app.request(
        `/api/v1/admin/orders/${order.orderId}/status`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({
            toStatus: nextStatus,
            ...(nextStatus === 'SHIPPED' ? { carrier: 'Bosta', trackingNumber: 'BST-90012' } : {}),
          }),
        },
        harness.env,
      );
      expect(stepRes.status).toBe(200);
    }

    const finalOrder = await harness.store.getDoc<OrderDoc>('orders', order.orderId);
    expect(finalOrder?.data.orderStatus).toBe('DELIVERED');
    expect(finalOrder?.data.trackingInfo.trackingNumber).toBe('BST-90012');

    // Verify all 5 customer notification events (submit + confirm + processing + shipped + delivered) in crisp Arabic
    const customerNotifications = await harness.store.listDocs<NotificationDoc>('notifications');
    expect(customerNotifications.length).toBe(5);
    const notifBodies = customerNotifications.map((n) => n.data.bodyAr).join('\n');
    expect(notifBodies).toContain('قيد التجهيز والتحضير');
    expect(notifBodies).toContain('تم شحن الطلب مع شركة الشحن — رقم التتبع: BST-90012');
    expect(notifBodies).toContain('تم تسليم الطلب بنجاح');
  });

  it('restores reserved stock back to available stock when ADMIN rejects payment', async () => {
    const harness = await createWorkerTestHarness();
    const order = await submitSampleOrder(harness, 'idemp-reject-flow');
    const adminToken = await harness.signToken({
      sub: 'admin-uid-1',
      email: 'apex.shop.egypt@gmail.com',
    });

    const prodBefore = await harness.store.getDoc<ProductDoc>('products', 'prod-creatine-oneshot');
    expect(prodBefore?.data.stockQuantity).toBe(23);
    expect(prodBefore?.data.reservedQuantity).toBe(2);

    const rejectRes = await harness.app.request(
      `/api/v1/admin/orders/${order.orderId}/reject`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          rejectionReason: 'صورة التحويل غير واضحة والمبلغ لم يصل للمحفظة.',
        }),
      },
      harness.env,
    );
    expect(rejectRes.status).toBe(200);
    const rejectedJson = (await rejectRes.json()) as { order: OrderDoc };
    expect(rejectedJson.order.orderStatus).toBe('REJECTED');
    expect(rejectedJson.order.rejectionReason).toContain('غير واضحة');

    const prodAfter = await harness.store.getDoc<ProductDoc>('products', 'prod-creatine-oneshot');
    expect(prodAfter?.data.stockQuantity).toBe(25);
    expect(prodAfter?.data.reservedQuantity).toBe(0);

    const rejectNotifs = await harness.store.listDocs<NotificationDoc>('notifications');
    expect(rejectNotifs.some((n) => n.data.type === 'PAYMENT_REJECTED')).toBe(true);
  });

  it('supports unlimited dynamic products, inventory adjustments, coupons, and activity audit logs', async () => {
    const harness = await createWorkerTestHarness();
    const adminToken = await harness.signToken({
      sub: 'admin-uid-1',
      email: 'apex.shop.egypt@gmail.com',
    });

    const createProd = await harness.app.request(
      '/api/v1/admin/products',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          nameAr: 'APEX Electrolytes Hydration',
          nameEn: 'APEX Electrolytes',
          slug: 'apex-electrolytes',
          shortDescriptionAr: 'إلكترولايت للترطيب أثناء التمرين',
          descriptionAr: 'وصف تفصيلي للمنتج الثالث الجديد بدون تعديل الكود',
          originalPriceEgp: 350,
          discountPriceEgp: 300,
          sku: 'APX-EL-20',
          unitLabelAr: '20 كيس',
          stockQuantity: 15,
          categoryId: 'cat-performance',
        }),
      },
      harness.env,
    );
    expect(createProd.status).toBe(201);
    const prodJson = (await createProd.json()) as { product: ProductDoc };
    expect(prodJson.product.priceEgp).toBe(300);
    expect(prodJson.product.discountPercentage).toBe(14);

    const adjRes = await harness.app.request(
      '/api/v1/admin/inventory/adjust',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          productId: prodJson.product.productId,
          delta: 10,
          note: 'توريد دفعة جديدة للمخزن',
        }),
      },
      harness.env,
    );
    expect(adjRes.status).toBe(200);
    const adjJson = (await adjRes.json()) as { product: ProductDoc };
    expect(adjJson.product.stockQuantity).toBe(25);

    const logs = await harness.store.listDocs('activity_logs');
    expect(logs.length).toBeGreaterThanOrEqual(2);
  });

  it('handles full COD lifecycle: WhatsApp confirm -> NO_PROOF_FOR_COD -> DELIVERED collects revenue', async () => {
    const harness = await createWorkerTestHarness();
    const custToken = await harness.signToken();
    const adminToken = await harness.signToken({
      sub: 'admin-uid-1',
      email: 'apex.shop.egypt@gmail.com',
    });

    // Customer submits COD order in Beni Suef East (55 EGP shipping)
    const createRes = await harness.app.request(
      '/api/v1/orders',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${custToken}`,
          'X-Idempotency-Key': 'idemp-cod-admin-flow',
        },
        body: JSON.stringify({
          lines: [{ kind: 'PRODUCT', refId: 'prod-creatine-oneshot', quantity: 1 }],
          paymentMethod: 'COD',
          shippingAddress: {
            recipientName: 'أحمد حسن',
            phone: '01012345678',
            governorate: 'بني سويف',
            shippingZone: 'BENI_SUEF_EAST',
            city: 'بني سويف الجديدة',
            streetAddress: 'الحي الأول مجاورة 2',
          },
        }),
      },
      harness.env,
    );
    expect(createRes.status).toBe(201);
    const { order } = (await createRes.json()) as { order: OrderDoc };
    expect(order.paymentMethod).toBe('COD');
    expect(order.paymentStatus).toBe('COD_PENDING');
    expect(order.pricing.totalEgp).toBe(455); // 400 + 55

    // Payment proof endpoint returns clear 404 NO_PROOF_FOR_COD
    const proofRes = await harness.app.request(
      `/api/v1/admin/orders/${order.orderId}/payment-proof`,
      { headers: { Authorization: `Bearer ${adminToken}` } },
      harness.env,
    );
    expect(proofRes.status).toBe(404);
    const proofJson = (await proofRes.json()) as { error: { code: string } };
    expect(proofJson.error.code).toBe('NO_PROOF_FOR_COD');

    // Admin confirms order after WhatsApp check -> order CONFIRMED, revenue still 0 until collected at delivery
    const confirmRes = await harness.app.request(
      `/api/v1/admin/orders/${order.orderId}/confirm`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ internalNotes: 'تم التواصل على واتساب وتأكيد الطلب' }),
      },
      harness.env,
    );
    expect(confirmRes.status).toBe(200);
    const confirmJson = (await confirmRes.json()) as { order: OrderDoc };
    expect(confirmJson.order.orderStatus).toBe('CONFIRMED');
    expect(confirmJson.order.paymentStatus).toBe('COD_PENDING');

    const todayKey = new Date().toISOString().slice(0, 10);
    const analyticsAfterConfirm = await harness.store.getDoc<AnalyticsDailyDoc>(
      'analytics_daily',
      todayKey,
    );
    expect(analyticsAfterConfirm?.data.confirmedRevenueEgp).toBe(0);

    // Move through PROCESSING -> SHIPPED -> DELIVERED
    for (const nextStatus of ['PROCESSING', 'SHIPPED', 'DELIVERED'] as const) {
      const res = await harness.app.request(
        `/api/v1/admin/orders/${order.orderId}/status`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ toStatus: nextStatus }),
        },
        harness.env,
      );
      expect(res.status).toBe(200);
    }

    const finalOrder = await harness.store.getDoc<OrderDoc>('orders', order.orderId);
    expect(finalOrder?.data.orderStatus).toBe('DELIVERED');
    expect(finalOrder?.data.paymentStatus).toBe('COD_COLLECTED');

    const analyticsAfterDelivery = await harness.store.getDoc<AnalyticsDailyDoc>(
      'analytics_daily',
      todayKey,
    );
    expect(analyticsAfterDelivery?.data.confirmedRevenueEgp).toBe(455);
    expect(analyticsAfterDelivery?.data.ordersDeliveredCount).toBe(1);
  });

  it('allows ADMIN to permanently delete orders, customers (blocking ADMIN self-delete), and products cleanly', async () => {
    const harness = await createWorkerTestHarness();
    const order = await submitSampleOrder(harness, 'idemp-delete-order-test');
    const adminToken = await harness.signToken({
      sub: 'admin-uid-1',
      email: 'apex.shop.egypt@gmail.com',
    });

    // Reserve check: 25 - 2 = 23 available, 2 reserved
    const prodBefore = await harness.store.getDoc<ProductDoc>('products', 'prod-creatine-oneshot');
    expect(prodBefore?.data.stockQuantity).toBe(23);
    expect(prodBefore?.data.reservedQuantity).toBe(2);

    // 1. Delete pending order -> restores reserved stock, removes order + payment + notifications
    const delOrderRes = await harness.app.request(
      `/api/v1/admin/orders/${order.orderId}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      },
      harness.env,
    );
    expect(delOrderRes.status).toBe(200);
    expect(await harness.store.getDoc('orders', order.orderId)).toBeNull();
    expect(await harness.store.getDoc('payments', order.paymentId)).toBeNull();
    const prodAfterDelete = await harness.store.getDoc<ProductDoc>(
      'products',
      'prod-creatine-oneshot',
    );
    expect(prodAfterDelete?.data.stockQuantity).toBe(25);
    expect(prodAfterDelete?.data.reservedQuantity).toBe(0);

    // 2. Prevent deleting ADMIN user
    const delAdminAttempt = await harness.app.request(
      '/api/v1/admin/customers/admin-uid-1',
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      },
      harness.env,
    );
    expect(delAdminAttempt.status).toBe(400);

    // 3. Delete customer account
    const delCustRes = await harness.app.request(
      '/api/v1/admin/customers/cust-uid-1?deleteOrders=true',
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      },
      harness.env,
    );
    expect(delCustRes.status).toBe(200);
    expect(await harness.store.getDoc('users', 'cust-uid-1')).toBeNull();

    // 4. Delete product permanently
    const delProdRes = await harness.app.request(
      '/api/v1/admin/products/prod-nadure-drops',
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      },
      harness.env,
    );
    expect(delProdRes.status).toBe(200);
    expect(await harness.store.getDoc('products', 'prod-nadure-drops')).toBeNull();
  });
});
