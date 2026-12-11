import { useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, Boxes, SlidersHorizontal } from 'lucide-react';
import { useAdminData } from '@/contexts/AdminDataContext';
import { adminApi } from '@/services/adminApi';
import type { AdminProduct } from '@/types/admin';
import { getLowStockProducts } from '@/utils/adminMetrics';

const REASON_LABELS: Record<string, string> = {
  ORDER_RESERVE: 'حجز لطلب جديد',
  ORDER_REJECT_RELEASE: 'استرداد بعد رفض الطلب',
  ORDER_CANCEL_RELEASE: 'استرداد بعد إلغاء الطلب',
  ADMIN_ADJUST: 'تعديل إداري للمخزون',
};

export function AdminInventoryPage() {
  const { snapshot, refreshData } = useAdminData();
  const [adjusting, setAdjusting] = useState<AdminProduct | null>(null);
  const [delta, setDelta] = useState('10');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; msg: string } | null>(null);

  const lowStock = useMemo(() => getLowStockProducts(snapshot.products), [snapshot.products]);

  const handleAdjust = async (e: FormEvent) => {
    e.preventDefault();
    if (!adjusting) return;
    setSaving(true);
    setNotice(null);
    try {
      await adminApi.adjustInventory(adjusting.productId, Number(delta), note.trim());
      setNotice({ ok: true, msg: 'تم تحديث رصيد المخزون وتوثيقه في سجل الحركات.' });
      setAdjusting(null);
      setNote('');
      await refreshData();
    } catch (err) {
      setNotice({ ok: false, msg: err instanceof Error ? err.message : 'تعذر تعديل المخزون.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-[22px] border border-border-hairline bg-white p-6 space-y-2">
        <p className="text-[11px] font-medium tracking-[0.12em] text-ink-muted uppercase">
          INVENTORY
        </p>
        <h2 className="text-2xl font-semibold text-ink-primary">إدارة المخزون</h2>
        <p className="text-xs sm:text-sm text-ink-secondary">
          الكميات المتاحة والمحجوزة للطلبات المعلقة، تنبيهات انخفاض المخزون، وسجل كامل لكل حركة.
        </p>
      </section>

      {lowStock.length > 0 ? (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 flex items-start gap-2.5 text-xs text-amber-950">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <div>
            <strong>تنبيه انخفاض المخزون ({lowStock.length} منتج):</strong>{' '}
            {lowStock.map((p) => `${p.nameAr} (${p.stockQuantity})`).join(' · ')}
          </div>
        </div>
      ) : null}

      {notice ? (
        <p
          className={`rounded-xl border p-3 text-xs ${
            notice.ok
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-900'
          }`}
        >
          {notice.msg}
        </p>
      ) : null}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {snapshot.products.map((p) => (
          <div
            key={p.productId}
            className="rounded-[20px] border border-border-hairline bg-white p-5 flex items-center justify-between gap-4 text-xs"
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2 font-semibold text-sm text-ink-primary">
                <Boxes className="h-4 w-4 text-apex-gold-deep" />
                <span>{p.nameAr}</span>
              </div>
              <p className="text-ink-secondary">
                متاح للبيع: <strong>{p.stockQuantity}</strong> · محجوز في طلبات PENDING:{' '}
                <strong>{p.reservedQuantity}</strong> · مباع: <strong>{p.soldCount}</strong>
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setDelta('10');
                setNote('توريد شحنة جديدة للمخزن');
                setAdjusting(p);
              }}
              className="inline-flex items-center gap-1 rounded-full bg-apex-obsidian px-4 py-2 font-semibold text-bg-commerce cursor-pointer"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-apex-gold" /> تعديل الرصيد
            </button>
          </div>
        ))}
      </div>

      {/* Inventory Movement Log */}
      <section className="rounded-[22px] border border-border-hairline bg-white p-6 space-y-3">
        <h3 className="text-sm font-semibold text-ink-primary">سجل حركات المخزون</h3>
        {snapshot.inventoryLogs.length === 0 ? (
          <p className="text-xs text-ink-muted">لا توجد حركات مخزون مسجلة بعد.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead className="bg-bg-commerce text-ink-secondary">
                <tr>
                  <th className="p-2.5 text-start">المنتج</th>
                  <th className="p-2.5 text-start">التغير</th>
                  <th className="p-2.5 text-start">الرصيد (قبل ← بعد)</th>
                  <th className="p-2.5 text-start">السبب</th>
                  <th className="p-2.5 text-start">الملاحظة</th>
                  <th className="p-2.5 text-start">التوقيت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-hairline">
                {snapshot.inventoryLogs.slice(0, 40).map((log) => (
                  <tr key={log.logId}>
                    <td className="p-2.5 font-medium">{log.productId}</td>
                    <td
                      className={`p-2.5 font-bold ${
                        log.changeDelta > 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                      dir="ltr"
                    >
                      {log.changeDelta > 0 ? `+${log.changeDelta}` : log.changeDelta}
                    </td>
                    <td className="p-2.5" dir="ltr">
                      {log.previousStock} → {log.newStock}
                    </td>
                    <td className="p-2.5">{REASON_LABELS[log.reason] ?? log.reason}</td>
                    <td className="p-2.5 text-ink-secondary">{log.note || '—'}</td>
                    <td className="p-2.5 text-ink-muted">
                      {new Date(log.timestamp).toLocaleString('ar-EG')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {adjusting ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          onClick={() => setAdjusting(null)}
        >
          <form
            onSubmit={(e) => void handleAdjust(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-[22px] bg-white p-6 space-y-4 text-xs"
          >
            <h3 className="text-base font-bold">تعديل مخزون: {adjusting.nameAr}</h3>
            <p className="text-ink-muted">الرصيد المتاح الحالي: {adjusting.stockQuantity}</p>
            <input
              type="number"
              required
              value={delta}
              onChange={(e) => setDelta(e.target.value)}
              placeholder="موجب للإضافة (+) أو سالب للخصم (-)"
              className="w-full rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
            />
            <input
              type="text"
              required
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="سبب التعديل (مطلوب للتوثيق)"
              className="w-full rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
            />
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={saving}
                className="flex-1 rounded-full bg-apex-obsidian py-2.5 font-semibold text-white cursor-pointer"
              >
                {saving ? 'جاري الحفظ...' : 'تنفيذ التعديل'}
              </button>
              <button
                type="button"
                onClick={() => setAdjusting(null)}
                className="rounded-full border border-border-hairline px-4 py-2.5 cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
