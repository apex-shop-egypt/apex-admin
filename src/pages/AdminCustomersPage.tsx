import { useMemo, useState } from 'react';
import { Search, User, X } from 'lucide-react';
import { useAdminData } from '@/contexts/AdminDataContext';
import type { AdminCustomerRecord } from '@/types/admin';
import { ORDER_STATUS_LABELS_AR } from '@/utils/adminMetrics';
import { formatEgp } from '@/utils/format';

export function AdminCustomersPage() {
  const { snapshot } = useAdminData();
  const [search, setSearch] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<AdminCustomerRecord | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return snapshot.customers;
    return snapshot.customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        (c.phone ?? '').toLowerCase().includes(q),
    );
  }, [snapshot.customers, search]);

  const customerOrders = useMemo(() => {
    if (!selectedCustomer) return [];
    return snapshot.orders.filter((o) => o.customerId === selectedCustomer.uid);
  }, [snapshot.orders, selectedCustomer]);

  return (
    <div className="space-y-6">
      <section className="rounded-[22px] border border-border-hairline bg-white p-6 space-y-2">
        <p className="text-[11px] font-medium tracking-[0.12em] text-ink-muted uppercase">
          CUSTOMERS
        </p>
        <h2 className="text-2xl font-semibold text-ink-primary">إدارة العملاء</h2>
        <p className="text-xs sm:text-sm text-ink-secondary">
          بيانات الحسابات المسجلة وإجمالي المشتريات المؤكدة وسجل الطلبات (بدون كشف أي كلمات مرور أو
          أسرار مصادقة).
        </p>
      </section>

      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute top-1/2 start-3.5 h-4 w-4 -translate-y-1/2 text-ink-muted" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="ابحث بالاسم، البريد الإلكتروني، أو رقم الهاتف..."
          className="w-full rounded-full border border-border-hairline bg-white py-2.5 ps-10 pe-4 text-xs"
        />
      </div>

      <section className="rounded-[22px] border border-border-hairline bg-white overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-ink-muted">
            لا يوجد عملاء مسجلون يطابقون البحث حالياً.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead className="bg-bg-commerce text-ink-secondary">
                <tr>
                  <th className="p-3.5 text-start">العميل</th>
                  <th className="p-3.5 text-start">البريد الإلكتروني</th>
                  <th className="p-3.5 text-start">الهاتف</th>
                  <th className="p-3.5 text-start">تاريخ التسجيل</th>
                  <th className="p-3.5 text-start">الطلبات</th>
                  <th className="p-3.5 text-start">المشتريات المؤكدة</th>
                  <th className="p-3.5 text-start">السجل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-hairline">
                {filtered.map((cust) => (
                  <tr key={cust.uid} className="hover:bg-bg-commerce/40">
                    <td className="p-3.5 font-semibold text-ink-primary">{cust.name || 'عميل'}</td>
                    <td className="p-3.5 text-ink-secondary" dir="ltr">
                      {cust.email}
                    </td>
                    <td className="p-3.5 text-ink-secondary" dir="ltr">
                      {cust.phone || '—'}
                    </td>
                    <td className="p-3.5 text-ink-muted">
                      {new Date(cust.createdAt).toLocaleDateString('ar-EG')}
                    </td>
                    <td className="p-3.5 font-medium">{cust.stats.orderCount}</td>
                    <td className="p-3.5 font-semibold text-apex-gold-deep">
                      {formatEgp(cust.stats.totalConfirmedSpentEgp)}
                    </td>
                    <td className="p-3.5">
                      <button
                        type="button"
                        onClick={() => setSelectedCustomer(cust)}
                        className="inline-flex items-center gap-1 rounded-full border border-border-hairline px-3 py-1 hover:bg-bg-commerce cursor-pointer"
                      >
                        <User className="h-3 w-3" /> عرض الطلبات
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selectedCustomer ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          onClick={() => setSelectedCustomer(null)}
        >
          <div
            className="w-full max-w-xl rounded-[24px] border border-border-hairline bg-white p-6 space-y-4 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border-hairline pb-3">
              <div>
                <h3 className="text-base font-bold">{selectedCustomer.name}</h3>
                <p className="text-ink-muted" dir="ltr">
                  {selectedCustomer.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCustomer(null)}
                className="cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {customerOrders.length === 0 ? (
              <p className="text-ink-muted py-4 text-center">لم يقم هذا العميل بأي طلبات بعد.</p>
            ) : (
              <div className="space-y-2.5 max-h-80 overflow-y-auto">
                {customerOrders.map((ord) => (
                  <div
                    key={ord.orderId}
                    className="rounded-xl bg-bg-commerce p-3 flex items-center justify-between"
                  >
                    <div>
                      <p className="font-bold" dir="ltr">
                        {ord.orderNumber}
                      </p>
                      <p className="text-ink-muted">
                        {ORDER_STATUS_LABELS_AR[ord.orderStatus]} ·{' '}
                        {new Date(ord.createdAt).toLocaleDateString('ar-EG')}
                      </p>
                    </div>
                    <strong>{formatEgp(ord.pricing.totalEgp)}</strong>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
