import { describe, expect, it } from 'vitest';
import { resolveAdminMediaUrl } from '@/services/adminApi';
import type { AdminOrder } from '@/types/admin';
import {
  buildDailySeriesFromOrders,
  computeOverviewMetrics,
  filterOrdersByDateRange,
  isOrderRevenueCollected,
} from '@/utils/adminMetrics';

function makeOrder(overrides: Partial<AdminOrder>): AdminOrder {
  return {
    orderId: 'ord-1',
    orderNumber: 'APX-2026-10001',
    customerId: 'cust-1',
    customerSnapshot: { name: 'عميل', email: 'c@example.com', phone: '01012345678' },
    items: [
      {
        kind: 'PRODUCT',
        refId: 'prod-creatine-oneshot',
        titleAr: 'APEX Creatine One Shot',
        unitOriginalPriceEgp: 400,
        unitFinalPriceEgp: 400,
        quantity: 1,
        lineTotalEgp: 400,
      },
    ],
    pricing: {
      subtotalEgp: 400,
      offerSavingsEgp: 0,
      couponCode: null,
      couponDiscountEgp: 0,
      shippingFeeEgp: 80,
      totalEgp: 480,
    },
    paymentType: 'ELECTRONIC',
    paymentMethod: 'INSTAPAY',
    paymentStatus: 'VERIFIED',
    orderStatus: 'CONFIRMED',
    senderPhone: '01012345678',
    targetAccountNumber: '01023008628',
    paymentId: 'pay-1',
    shippingAddress: {
      recipientName: 'عميل',
      phone: '01012345678',
      governorate: 'القاهرة',
      city: 'مدينة نصر',
      streetAddress: '10 شارع الطيران',
    },
    trackingInfo: { carrier: null, trackingNumber: null, estimatedDeliveryDays: '2-3 أيام' },
    statusTimeline: [],
    rejectionReason: null,
    createdAt: '2026-12-10T10:00:00.000Z',
    confirmedAt: '2026-12-10T11:00:00.000Z',
    confirmedBy: 'admin-1',
    updatedAt: '2026-12-10T11:00:00.000Z',
    ...overrides,
  };
}

describe('Admin Metrics, Date Filters & COD vs Electronic Accounting', () => {
  it('separates confirmed electronic revenue from unpaid pending COD revenue', () => {
    const elecConfirmed = makeOrder({
      orderId: 'o1',
      paymentType: 'ELECTRONIC',
      paymentMethod: 'INSTAPAY',
      orderStatus: 'CONFIRMED',
      pricing: {
        subtotalEgp: 400,
        offerSavingsEgp: 0,
        couponCode: null,
        couponDiscountEgp: 0,
        shippingFeeEgp: 80,
        totalEgp: 480,
      },
    });
    const codConfirmedNotDelivered = makeOrder({
      orderId: 'o2',
      paymentType: 'COD',
      paymentMethod: 'COD',
      paymentStatus: 'COD_PENDING',
      orderStatus: 'CONFIRMED',
      pricing: {
        subtotalEgp: 250,
        offerSavingsEgp: 0,
        couponCode: null,
        couponDiscountEgp: 0,
        shippingFeeEgp: 30,
        totalEgp: 280,
      },
    });
    const codDelivered = makeOrder({
      orderId: 'o3',
      paymentType: 'COD',
      paymentMethod: 'COD',
      paymentStatus: 'COD_COLLECTED',
      orderStatus: 'DELIVERED',
      pricing: {
        subtotalEgp: 600,
        offerSavingsEgp: 200,
        couponCode: null,
        couponDiscountEgp: 0,
        shippingFeeEgp: 55,
        totalEgp: 655,
      },
    });
    const rejected = makeOrder({
      orderId: 'o4',
      orderStatus: 'REJECTED',
      paymentStatus: 'REJECTED',
    });

    expect(isOrderRevenueCollected(elecConfirmed)).toBe(true);
    expect(isOrderRevenueCollected(codConfirmedNotDelivered)).toBe(false);
    expect(isOrderRevenueCollected(codDelivered)).toBe(true);
    expect(isOrderRevenueCollected(rejected)).toBe(false);

    const metrics = computeOverviewMetrics([
      elecConfirmed,
      codConfirmedNotDelivered,
      codDelivered,
      rejected,
    ]);
    expect(metrics.totalOrders).toBe(4);
    expect(metrics.confirmedRevenueEgp).toBe(480 + 655);
    expect(metrics.grossSubmittedValueEgp).toBe(480 + 280 + 655);
    expect(metrics.rejectedOrders).toBe(1);
    expect(metrics.deliveredOrders).toBe(1);
    expect(buildDailySeriesFromOrders([elecConfirmed, codDelivered]).length).toBe(1);
  });

  it('filters orders accurately for this_month, prev_month, and custom ranges', () => {
    const now = new Date('2026-12-15T12:00:00Z');
    const decOrder = makeOrder({ orderId: 'dec', createdAt: '2026-12-11T10:00:00Z' });
    const novOrder = makeOrder({ orderId: 'nov', createdAt: '2026-11-20T10:00:00Z' });

    expect(
      filterOrdersByDateRange(
        [decOrder, novOrder],
        { preset: 'this_month', customStart: '', customEnd: '' },
        now,
      ).map((o) => o.orderId),
    ).toEqual(['dec']);

    expect(
      filterOrdersByDateRange(
        [decOrder, novOrder],
        { preset: 'prev_month', customStart: '', customEnd: '' },
        now,
      ).map((o) => o.orderId),
    ).toEqual(['nov']);

    expect(
      filterOrdersByDateRange(
        [decOrder, novOrder],
        { preset: 'custom', customStart: '2026-11-01', customEnd: '2026-11-30' },
        now,
      ).map((o) => o.orderId),
    ).toEqual(['nov']);
  });

  it('resolves admin product campaign paths, API proxy paths, and Google Drive URLs cleanly', () => {
    expect(resolveAdminMediaUrl('/campaign/prod-creatine-podium.png')).toBe(
      '/campaign/prod-creatine-podium.png',
    );
    expect(resolveAdminMediaUrl('/api/v1/media/driveFileId999')).toMatch(
      /\/api\/v1\/media\/driveFileId999$/,
    );
    expect(resolveAdminMediaUrl('https://drive.google.com/file/d/driveFileId888/view')).toMatch(
      /\/api\/v1\/media\/driveFileId888$/,
    );
  });
});
