import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { DateFilterBar } from '@/components/DateFilterBar';
import { useAdminData } from '@/contexts/AdminDataContext';
import {
  buildDailySeriesFromOrders,
  computeOverviewMetrics,
  filterOrdersByDateRange,
  type DateRangeFilterState,
} from '@/utils/adminMetrics';
import { formatEgp } from '@/utils/format';

const CHART_COLORS = ['#B8862D', '#141210', '#6D2882', '#059669', '#2563EB', '#DC2626', '#78716C'];

export function AdminAnalyticsPage() {
  const { snapshot } = useAdminData();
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
      : [{ date: 'بدون بيانات', ordersCount: 0, confirmedRevenueEgp: 0, grossValueEgp: 0 }];
  }, [filteredOrders]);

  const thisMonthMetrics = useMemo(
    () =>
      computeOverviewMetrics(
        filterOrdersByDateRange(snapshot.orders, {
          preset: 'this_month',
          customStart: '',
          customEnd: '',
        }),
      ),
    [snapshot.orders],
  );
  const prevMonthMetrics = useMemo(
    () =>
      computeOverviewMetrics(
        filterOrdersByDateRange(snapshot.orders, {
          preset: 'prev_month',
          customStart: '',
          customEnd: '',
        }),
      ),
    [snapshot.orders],
  );

  const productSalesSeries =
    metrics.bestSellingProducts.length > 0
      ? metrics.bestSellingProducts
      : [{ refId: 'none', titleAr: 'لا توجد مبيعات', units: 0, revenueEgp: 0 }];

  return (
    <div className="space-y-6">
      <section className="rounded-[22px] border border-border-hairline bg-white p-6 space-y-2">
        <p className="text-[11px] font-medium tracking-[0.12em] text-ink-muted uppercase">
          ANALYTICS
        </p>
        <h2 className="text-2xl font-semibold text-ink-primary">التحليلات والرسوم البيانية</h2>
        <p className="text-xs sm:text-sm text-ink-secondary">
          تحليل الإيرادات المؤكدة والمحصّلة مقابل إجمالي قيمة الطلبات وتوزيع وسائل الدفع والمحافظات
          عبر Recharts (بدون افتراض أي تكلفة أو صافي ربح غير مسجل).
        </p>
      </section>

      <DateFilterBar value={dateFilter} onChange={setDateFilter} />

      {/* Monthly Comparison */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-[20px] border border-border-hairline bg-white p-5 space-y-1.5">
          <p className="text-xs text-ink-muted">مقارنة الشهر الحالي</p>
          <p className="text-2xl font-bold text-ink-primary">
            {formatEgp(thisMonthMetrics.confirmedRevenueEgp)}
          </p>
          <p className="text-xs text-ink-secondary">
            عدد الطلبات: {thisMonthMetrics.totalOrders} · إجمالي مقدم:{' '}
            {formatEgp(thisMonthMetrics.grossSubmittedValueEgp)}
          </p>
        </div>
        <div className="rounded-[20px] border border-border-hairline bg-white p-5 space-y-1.5">
          <p className="text-xs text-ink-muted">الشهر الماضي</p>
          <p className="text-2xl font-bold text-ink-primary">
            {formatEgp(prevMonthMetrics.confirmedRevenueEgp)}
          </p>
          <p className="text-xs text-ink-secondary">
            عدد الطلبات: {prevMonthMetrics.totalOrders} · إجمالي مقدم:{' '}
            {formatEgp(prevMonthMetrics.grossSubmittedValueEgp)}
          </p>
        </div>
      </section>

      {/* Revenue Over Time + Orders Over Time */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-[22px] border border-border-hairline bg-white p-6 space-y-3">
          <h3 className="text-sm font-semibold text-ink-primary">
            تطور الإيرادات المؤكدة مقابل إجمالي الطلبات (EGP)
          </h3>
          <div className="w-full h-60" dir="ltr">
            <ResponsiveContainer width="100%" height={240} minWidth={200}>
              <AreaChart data={dailySeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e0d8" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Area
                  type="monotone"
                  dataKey="confirmedRevenueEgp"
                  name="إيراد مؤكد"
                  stroke="#B8862D"
                  fill="#F7EFE0"
                />
                <Area
                  type="monotone"
                  dataKey="grossValueEgp"
                  name="إجمالي مقدم"
                  stroke="#141210"
                  fill="#EFEAE2"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="rounded-[22px] border border-border-hairline bg-white p-6 space-y-3">
          <h3 className="text-sm font-semibold text-ink-primary">حجم الطلبات بمرور الوقت</h3>
          <div className="w-full h-60" dir="ltr">
            <ResponsiveContainer width="100%" height={240} minWidth={200}>
              <BarChart data={dailySeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e0d8" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="ordersCount" name="الطلبات" fill="#141210" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Product Sales + Payment Methods + Order Statuses */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="rounded-[22px] border border-border-hairline bg-white p-6 space-y-3">
          <h3 className="text-sm font-semibold text-ink-primary">مبيعات المنتجات (وحدات)</h3>
          <div className="w-full h-56" dir="ltr">
            <ResponsiveContainer width="100%" height={224} minWidth={180}>
              <BarChart data={productSalesSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e0d8" />
                <XAxis dataKey="titleAr" tick={{ fontSize: 10 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="units" name="الوحدات" fill="#B8862D" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="rounded-[22px] border border-border-hairline bg-white p-6 space-y-3">
          <h3 className="text-sm font-semibold text-ink-primary">توزيع طرق الدفع</h3>
          <div className="w-full h-56" dir="ltr">
            <ResponsiveContainer width="100%" height={224} minWidth={180}>
              <PieChart>
                <Pie
                  data={metrics.paymentMethodBreakdown}
                  dataKey="count"
                  nameKey="label"
                  outerRadius={72}
                  label
                >
                  {metrics.paymentMethodBreakdown.map((entry, idx) => (
                    <Cell key={entry.method} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="rounded-[22px] border border-border-hairline bg-white p-6 space-y-3">
          <h3 className="text-sm font-semibold text-ink-primary">توزيع حالات الطلبات</h3>
          <div className="w-full h-56" dir="ltr">
            <ResponsiveContainer width="100%" height={224} minWidth={180}>
              <PieChart>
                <Pie
                  data={metrics.statusBreakdown}
                  dataKey="count"
                  nameKey="label"
                  outerRadius={72}
                  label
                >
                  {metrics.statusBreakdown.map((entry, idx) => (
                    <Cell key={entry.status} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>
    </div>
  );
}
