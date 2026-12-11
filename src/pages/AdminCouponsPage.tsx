import { useState, type FormEvent } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { useAdminData } from '@/contexts/AdminDataContext';
import { adminApi } from '@/services/adminApi';
import { formatEgp } from '@/utils/format';

export function AdminCouponsPage() {
  const { snapshot, refreshData } = useAdminData();
  const [modalOpen, setModalOpen] = useState(false);

  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState<'PERCENTAGE' | 'FIXED_EGP'>('PERCENTAGE');
  const [discountValue, setDiscountValue] = useState('10');
  const [maximumDiscountEgp, setMaximumDiscountEgp] = useState('150');
  const [minimumOrderEgp, setMinimumOrderEgp] = useState('250');
  const [usageLimit, setUsageLimit] = useState('100');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [restrictedProductIds, setRestrictedProductIds] = useState<string[]>([]);
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; msg: string } | null>(null);

  const toggleProductRestriction = (pid: string) => {
    setRestrictedProductIds((prev) =>
      prev.includes(pid) ? prev.filter((id) => id !== pid) : [...prev, pid],
    );
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      await adminApi.createCoupon({
        code: code.trim().toUpperCase(),
        discountType,
        discountValue: Number(discountValue),
        maximumDiscountEgp: maximumDiscountEgp.trim() ? Number(maximumDiscountEgp) : null,
        minimumOrderEgp: Number(minimumOrderEgp || 0),
        usageLimit: usageLimit.trim() ? Number(usageLimit) : null,
        restrictedProductIds,
        startDate: startDate ? `${startDate}T00:00:00.000Z` : null,
        endDate: endDate ? `${endDate}T23:59:59.000Z` : null,
        isActive,
      });
      setNotice({ ok: true, msg: 'تم إنشاء كوبون الخصم وتفعيله بنجاح.' });
      setModalOpen(false);
      await refreshData();
    } catch (err) {
      setNotice({ ok: false, msg: err instanceof Error ? err.message : 'تعذر حفظ الكوبون.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-[22px] border border-border-hairline bg-white p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-medium tracking-[0.12em] text-ink-muted uppercase">
            COUPONS
          </p>
          <h2 className="text-2xl font-semibold text-ink-primary">إدارة كوبونات الخصم</h2>
          <p className="text-xs sm:text-sm text-ink-secondary">
            كوبونات نسبة مئوية أو خصم ثابت بالجنيه المصري، حدود الاستخدام، وصلاحية التواريخ.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setCode('');
            setRestrictedProductIds([]);
            setModalOpen(true);
          }}
          className="inline-flex items-center gap-2 rounded-full bg-apex-obsidian px-5 py-2.5 text-xs font-semibold text-bg-commerce cursor-pointer"
        >
          <Plus className="h-4 w-4 text-apex-gold" />
          إضافة كوبون خصم
        </button>
      </section>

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

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {snapshot.coupons.length === 0 ? (
          <div className="md:col-span-2 lg:col-span-3 rounded-[22px] border border-border-hairline bg-white p-8 text-center text-xs text-ink-muted">
            لا توجد كوبونات مضافة في Firestore بعد. أضف أول كوبون ليُفعّل مباشرة في السلة.
          </div>
        ) : (
          snapshot.coupons.map((cp) => (
            <div
              key={cp.code}
              className="rounded-[22px] border border-border-hairline bg-white p-5 space-y-2.5 text-xs"
            >
              <div className="flex items-center justify-between">
                <span className="text-base font-bold tracking-wider text-ink-primary" dir="ltr">
                  {cp.code}
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                    cp.isActive
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-neutral-200 text-neutral-700'
                  }`}
                >
                  {cp.isActive ? 'فعال' : 'متوقف'}
                </span>
              </div>
              <p className="font-semibold text-apex-gold-deep">
                الخصم:{' '}
                {cp.discountType === 'PERCENTAGE'
                  ? `${cp.discountValue}%`
                  : formatEgp(cp.discountValue)}
              </p>
              <p className="text-ink-secondary">
                الحد الأدنى للطلب: {formatEgp(cp.minimumOrderEgp)}
              </p>
              <p className="text-ink-muted">
                الاستخدام: {cp.usedCount} / {cp.usageLimit ?? 'غير محدود'}
              </p>
              <div className="flex flex-wrap gap-2 pt-2 border-t border-border-hairline">
                <button
                  type="button"
                  onClick={() => {
                    void adminApi
                      .updateCoupon(cp.code, {
                        code: cp.code,
                        discountType: cp.discountType,
                        discountValue: cp.discountValue,
                        maximumDiscountEgp: cp.maximumDiscountEgp,
                        minimumOrderEgp: cp.minimumOrderEgp,
                        usageLimit: cp.usageLimit,
                        restrictedProductIds: cp.restrictedProductIds,
                        startDate: cp.startDate,
                        endDate: cp.endDate,
                        isActive: !cp.isActive,
                      })
                      .then(() => refreshData());
                  }}
                  className="rounded-full border border-border-hairline px-3 py-1 cursor-pointer"
                >
                  {cp.isActive ? 'إيقاف' : 'تفعيل'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void adminApi.deleteCoupon(cp.code).then(() => refreshData());
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-red-200 text-red-700 px-3 py-1 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" /> حذف
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {modalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={(e) => void handleSave(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-[24px] border border-border-hairline bg-white p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-border-hairline pb-3">
              <h3 className="text-base font-bold">كوبون خصم جديد</h3>
              <button type="button" onClick={() => setModalOpen(false)} className="cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                required
                placeholder="كود الكوبون (مثال: APEX15)"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                dir="ltr"
                className="rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2 uppercase"
              />
              <select
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value as 'PERCENTAGE' | 'FIXED_EGP')}
                className="rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
              >
                <option value="PERCENTAGE">نسبة مئوية (%)</option>
                <option value="FIXED_EGP">مبلغ ثابت (ج.م)</option>
              </select>
              <input
                required
                type="number"
                placeholder="قيمة الخصم"
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                className="rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
              />
              <input
                type="number"
                placeholder="الحد الأقصى للخصم (ج.م)"
                value={maximumDiscountEgp}
                onChange={(e) => setMaximumDiscountEgp(e.target.value)}
                className="rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
              />
              <input
                type="number"
                placeholder="الحد الأدنى للطلب (ج.م)"
                value={minimumOrderEgp}
                onChange={(e) => setMinimumOrderEgp(e.target.value)}
                className="rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
              />
              <input
                type="number"
                placeholder="أقصى عدد استخدامات"
                value={usageLimit}
                onChange={(e) => setUsageLimit(e.target.value)}
                className="rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
              />
              <input
                type="date"
                aria-label="بداية الصلاحية"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
              />
              <input
                type="date"
                aria-label="نهاية الصلاحية"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
              />
            </div>

            {snapshot.products.length > 0 ? (
              <div className="space-y-1.5">
                <p className="font-semibold text-ink-secondary">
                  تقييد بمنتجات محددة (اتركه فارغاً لتطبيق الكوبون على كل السلة):
                </p>
                <div className="flex flex-wrap gap-2">
                  {snapshot.products.map((p) => (
                    <label
                      key={p.productId}
                      className="inline-flex items-center gap-1.5 rounded-full bg-bg-commerce px-3 py-1 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={restrictedProductIds.includes(p.productId)}
                        onChange={() => toggleProductRestriction(p.productId)}
                      />
                      {p.nameAr}
                    </label>
                  ))}
                </div>
              </div>
            ) : null}

            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
              />
              تفعيل الكوبون فوراً
            </label>

            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-full bg-apex-obsidian py-2.5 text-sm font-semibold text-white cursor-pointer"
            >
              {saving ? 'جاري الإنشاء...' : 'حفظ الكوبون'}
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
