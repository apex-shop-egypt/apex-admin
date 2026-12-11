import type { AdminOrder, AdminProduct, OrderStatus } from '@/types/admin';

export type DateRangePreset = 'today' | '7d' | 'this_month' | 'prev_month' | 'all' | 'custom';

export interface DateRangeFilterState {
  preset: DateRangePreset;
  customStart: string;
  customEnd: string;
}

export function isOrderRevenueCollected(order: AdminOrder): boolean {
  if (order.orderStatus === 'REJECTED' || order.orderStatus === 'CANCELLED') {
    return false;
  }
  if (order.paymentMethod === 'COD' || order.paymentType === 'COD') {
    return order.orderStatus === 'DELIVERED' || order.paymentStatus === 'COD_COLLECTED';
  }
  return (
    order.orderStatus === 'CONFIRMED' ||
    order.orderStatus === 'PROCESSING' ||
    order.orderStatus === 'SHIPPED' ||
    order.orderStatus === 'DELIVERED'
  );
}

export function filterOrdersByDateRange(
  orders: AdminOrder[],
  filter: DateRangeFilterState,
  now: Date = new Date(),
): AdminOrder[] {
  if (filter.preset === 'all') return orders;

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const endOfToday = startOfToday + 86_400_000 - 1;

  let minMs = 0;
  let maxMs = Number.MAX_SAFE_INTEGER;

  if (filter.preset === 'today') {
    minMs = startOfToday;
    maxMs = endOfToday;
  } else if (filter.preset === '7d') {
    minMs = startOfToday - 6 * 86_400_000;
    maxMs = endOfToday;
  } else if (filter.preset === 'this_month') {
    minMs = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    maxMs = endOfToday;
  } else if (filter.preset === 'prev_month') {
    minMs = new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime();
    maxMs = new Date(now.getFullYear(), now.getMonth(), 1).getTime() - 1;
  } else if (filter.preset === 'custom') {
    minMs = filter.customStart ? new Date(`${filter.customStart}T00:00:00`).getTime() : 0;
    maxMs = filter.customEnd
      ? new Date(`${filter.customEnd}T23:59:59.999`).getTime()
      : Number.MAX_SAFE_INTEGER;
  }

  return orders.filter((ord) => {
    const t = Date.parse(ord.createdAt);
    if (Number.isNaN(t)) return false;
    return t >= minMs && t <= maxMs;
  });
}

export interface ComputedOverviewMetrics {
  totalOrders: number;
  pendingOrders: number;
  confirmedOrders: number;
  processingOrShippedOrders: number;
  deliveredOrders: number;
  rejectedOrders: number;
  cancelledOrders: number;
  confirmedRevenueEgp: number;
  grossSubmittedValueEgp: number;
  averageOrderValueEgp: number;
  bestSellingProducts: Array<{ refId: string; titleAr: string; units: number; revenueEgp: number }>;
  paymentMethodBreakdown: Array<{ method: string; label: string; count: number; valueEgp: number }>;
  statusBreakdown: Array<{ status: OrderStatus; label: string; count: number }>;
}

export const ORDER_STATUS_LABELS_AR: Record<OrderStatus, string> = {
  PENDING: 'قيد المراجعة',
  CONFIRMED: 'مؤكد',
  PROCESSING: 'قيد التجهيز',
  SHIPPED: 'تم الشحن',
  DELIVERED: 'تم التسليم',
  REJECTED: 'مرفوض',
  CANCELLED: 'ملغي',
};

export function computeOverviewMetrics(orders: AdminOrder[]): ComputedOverviewMetrics {
  let pendingOrders = 0;
  let confirmedOrders = 0;
  let processingOrShippedOrders = 0;
  let deliveredOrders = 0;
  let rejectedOrders = 0;
  let cancelledOrders = 0;
  let confirmedRevenueEgp = 0;
  let grossSubmittedValueEgp = 0;

  const prodMap = new Map<string, { titleAr: string; units: number; revenueEgp: number }>();
  const payStats: Record<'INSTAPAY' | 'WALLET' | 'COD', { count: number; valueEgp: number }> = {
    INSTAPAY: { count: 0, valueEgp: 0 },
    WALLET: { count: 0, valueEgp: 0 },
    COD: { count: 0, valueEgp: 0 },
  };
  const statusCounts: Record<OrderStatus, number> = {
    PENDING: 0,
    CONFIRMED: 0,
    PROCESSING: 0,
    SHIPPED: 0,
    DELIVERED: 0,
    REJECTED: 0,
    CANCELLED: 0,
  };

  for (const ord of orders) {
    statusCounts[ord.orderStatus] = (statusCounts[ord.orderStatus] ?? 0) + 1;
    if (ord.orderStatus === 'PENDING') pendingOrders += 1;
    if (ord.orderStatus === 'CONFIRMED') confirmedOrders += 1;
    if (ord.orderStatus === 'PROCESSING' || ord.orderStatus === 'SHIPPED') {
      processingOrShippedOrders += 1;
    }
    if (ord.orderStatus === 'DELIVERED') deliveredOrders += 1;
    if (ord.orderStatus === 'REJECTED') rejectedOrders += 1;
    if (ord.orderStatus === 'CANCELLED') cancelledOrders += 1;

    if (ord.orderStatus !== 'REJECTED' && ord.orderStatus !== 'CANCELLED') {
      grossSubmittedValueEgp += ord.pricing.totalEgp;
      const pm = payStats[ord.paymentMethod];
      if (pm) {
        pm.count += 1;
        pm.valueEgp += ord.pricing.totalEgp;
      }
    }

    if (isOrderRevenueCollected(ord)) {
      confirmedRevenueEgp += ord.pricing.totalEgp;
      for (const item of ord.items) {
        const cur = prodMap.get(item.refId) ?? {
          titleAr: item.titleAr,
          units: 0,
          revenueEgp: 0,
        };
        cur.units += item.quantity;
        cur.revenueEgp += item.lineTotalEgp;
        prodMap.set(item.refId, cur);
      }
    }
  }

  const revenueOrdersCount = orders.filter(isOrderRevenueCollected).length;
  const averageOrderValueEgp =
    revenueOrdersCount > 0 ? Math.round(confirmedRevenueEgp / revenueOrdersCount) : 0;

  const bestSellingProducts = Array.from(prodMap.entries())
    .map(([refId, d]) => ({ refId, ...d }))
    .sort((a, b) => b.units - a.units);

  const paymentMethodBreakdown = [
    { method: 'INSTAPAY', label: 'إنستا باي', ...payStats.INSTAPAY },
    { method: 'WALLET', label: 'محفظة إلكترونية', ...payStats.WALLET },
    { method: 'COD', label: 'دفع عند الاستلام (COD)', ...payStats.COD },
  ];

  const statusBreakdown = (Object.keys(statusCounts) as OrderStatus[]).map((status) => ({
    status,
    label: ORDER_STATUS_LABELS_AR[status],
    count: statusCounts[status],
  }));

  return {
    totalOrders: orders.length,
    pendingOrders,
    confirmedOrders,
    processingOrShippedOrders,
    deliveredOrders,
    rejectedOrders,
    cancelledOrders,
    confirmedRevenueEgp,
    grossSubmittedValueEgp,
    averageOrderValueEgp,
    bestSellingProducts,
    paymentMethodBreakdown,
    statusBreakdown,
  };
}

export function buildDailySeriesFromOrders(orders: AdminOrder[]) {
  const byDay = new Map<
    string,
    { date: string; ordersCount: number; confirmedRevenueEgp: number; grossValueEgp: number }
  >();
  for (const ord of orders) {
    const date = ord.createdAt.slice(0, 10) || 'غير محدد';
    const cur = byDay.get(date) ?? {
      date,
      ordersCount: 0,
      confirmedRevenueEgp: 0,
      grossValueEgp: 0,
    };
    cur.ordersCount += 1;
    if (ord.orderStatus !== 'REJECTED' && ord.orderStatus !== 'CANCELLED') {
      cur.grossValueEgp += ord.pricing.totalEgp;
    }
    if (isOrderRevenueCollected(ord)) {
      cur.confirmedRevenueEgp += ord.pricing.totalEgp;
    }
    byDay.set(date, cur);
  }
  return Array.from(byDay.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export function getLowStockProducts(products: AdminProduct[]): AdminProduct[] {
  return products.filter((p) => p.isActive && p.stockQuantity <= p.lowStockThreshold);
}
