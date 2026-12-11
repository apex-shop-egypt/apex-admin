import { useMemo, useState } from 'react';
import { RefreshCw, TrendingUp } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { DateFilterBar } from '@/components/DateFilterBar';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import { useAdminData } from '@/contexts/AdminDataContext';
import {
  buildDailySeriesFromOrders,
  computeOverviewMetrics,
  filterOrdersByDateRange,
  getLowStockProducts,
  type DateRangeFilterState,
} from '@/utils/adminMetrics';
import { formatEgp } from '@/utils/format';

export function AdminOverviewPage() {
  const { isLiveFirebase, status } = useAdminAuth();
  const { snapshot, isLoading, refreshData } = useAdminData();
  const [dateFilter, setDateFilter] = useState<DateRangeFilterState>({
    preset: 'all',
    customStart: '',
    customEnd: '',
  });

  const filteredOrders = useMemo(
    () => filterOrdersByDateRange(snapshot.orders, dateFilter),
    [snapshot.orders, dateFilter],
  );
  const metrics = useMemo(() => computeOverviewMetrics(filteredOrders), [filteredOrders]);
  const dailySeries = useMemo(() => {
    const built = buildDailySeriesFromOrders(filteredOrders);
    return built.length > 0
      ? built
      : [{ date: 'لا توجد طلبات', ordersCount: 0, confirmedRevenueEgp: 0, grossValueEgp: 0 }];
  }, [filteredOrders]);
  const lowStock = useMemo(() => getLowStockProducts(snapshot.products), [snapshot.products]);

  const cards = [
    {
      label: 'الإيرادات المؤكدة والمحصّلة فعلياً',
      value: formatEgp(metrics.confirmedRevenueEgp),
      sub: `قيمة إجمالي الطلبات المقدمة: ${formatEgp(metrics.grossSubmittedValueEgp)}`,
    },
    {
      label: 'إجمالي الطلبات',
      value: String(metrics.totalOrders),
      sub: `بانتظار التأكيد: ${metrics.pendingOrders}`,
    },
    {
      label: 'طلبات مؤكدة / تم تسليمها',
      value: `${metrics.confirmedOrders + metrics.processingOrShippedOrders + metrics.deliveredOrders} / ${metrics.deliveredOrders}`,
      sub: `مرفوضة: ${metrics.rejectedOrders}`,
    },
    {
      label: 'متوسط قيمة الطلب المؤكد',
      value: formatEgp(metrics.averageOrderValueEgp),
      sub: `العملاء المسجلون: ${snapshot.customers.length}`,
    },
  ];

  return (
    <div className="space-y-6">
      <section className="rounded-[22px] border border-border-hairline bg-white p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-[11px] font-medium tracking-[0.12em] text-ink-muted uppercase">
            OVERVIEW
          </p>
          <h2 className="text-2xl font-semibold text-ink-primary">نظرة عامة على المتجر</h2>
          <p className="text-xs sm:text-sm text-ink-secondary">
            إجمالي الإيرادات المؤكدة (المحوّلة أو المحصّلة عند التسليم)، الطلبات حسب الحالة، ومتابعة
            الأكثر مبيعاً.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {isLiveFirebase && status === 'authorized' ? (
            <button
              type="button"
              disabled={isLoading}
              onClick={() => void refreshData()}
              className="inline-flex items-center gap-1.5 rounded-full border border-border-hairline bg-bg-commerce px-4 py-2 text-xs font-medium hover:bg-bg-card cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>تحديث البيانات</span>
            </button>
          ) : null}
        </div>
      </section>

      <DateFilterBar value={dateFilter} onChange={setDateFilter} />

      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {cards.map((c) => (
          <div
            key={c.label}
            className="rounded-2xl border border-border-hairline bg-white p-5 space-y-1.5"
          >
            <p className="text-xs text-ink-muted">{c.label}</p>
            <p className="text-2xl font-bold text-ink-primary">{c.value}</p>
            <p className="text-[11px] text-ink-secondary">{c.sub}</p>
          </div>
        ))}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-[1.35fr_0.65fr] gap-6">
        <section className="rounded-[22px] border border-border-hairline bg-white p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-ink-primary flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-apex-gold-deep" />
              <span>الإيرادات والطلبات اليومية (ج.م)</span>
            </h3>
          </div>
          <div className="w-full h-60" dir="ltr">
            <ResponsiveContainer width="100%" height={240} minWidth={220}>
              <BarChart data={dailySeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e0d8" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar
                  dataKey="confirmedRevenueEgp"
                  name="إيراد مؤكد"
                  fill="#D4AF37"
                  radius={[8, 8, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="rounded-[22px] border border-border-hairline bg-white p-6 space-y-4">
          <h3 className="text-sm font-semibold text-ink-primary">الأكثر مبيعاً وتنبيهات المخزون</h3>

          <div className="space-y-2.5 text-xs">
            <p className="font-semibold text-ink-secondary">المنتجات والباقات الأكثر طلباً</p>
            {metrics.bestSellingProducts.length === 0 ? (
              <p className="text-ink-muted">لا توجد مبيعات مؤكدة ضمن النطاق الزمني المحدد.</p>
            ) : (
              <ul className="space-y-2">
                {metrics.bestSellingProducts.slice(0, 5).map((item) => (
                  <li
                    key={item.refId}
                    className="flex items-center justify-between rounded-xl bg-bg-commerce px-3 py-2"
                  >
                    <span className="truncate font-medium text-ink-primary">{item.titleAr}</span>
                    <span className="shrink-0 font-semibold text-apex-gold-deep">
                      {item.units} وحدة · {formatEgp(item.revenueEgp)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="border-t border-border-hairline pt-4 space-y-2 text-xs">
            <p className="font-semibold text-ink-secondary">تنبيهات انخفاض المخزون</p>
            {lowStock.length === 0 ? (
              <p className="text-emerald-700">جميع المنتجات النشطة بمستويات مخزون آمنة.</p>
            ) : (
              <ul className="space-y-1.5">
                {lowStock.map((p) => (
                  <li
                    key={p.productId}
                    className="flex justify-between rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-amber-950"
                  >
                    <span>{p.nameAr}</span>
                    <strong>متبقي {p.stockQuantity}</strong>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
