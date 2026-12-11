import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Edit3, Plus, Trash2, Upload, X } from 'lucide-react';
import { useAdminData } from '@/contexts/AdminDataContext';
import { ADMIN_MEDIA_FALLBACK_SVG, adminApi, resolveAdminMediaUrl } from '@/services/adminApi';
import type { AdminOffer } from '@/types/admin';
import { formatEgp } from '@/utils/format';

export function AdminOffersPage() {
  const { snapshot, refreshData } = useAdminData();
  const [editing, setEditing] = useState<AdminOffer | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const [titleAr, setTitleAr] = useState('');
  const [slug, setSlug] = useState('');
  const [descriptionAr, setDescriptionAr] = useState('');
  const [offerType, setOfferType] = useState<'BUNDLE' | 'PRODUCT_DISCOUNT'>('BUNDLE');
  const [productId, setProductId] = useState(
    snapshot.products[0]?.productId ?? 'prod-creatine-oneshot',
  );
  const [quantity, setQuantity] = useState('2');
  const [originalPriceEgp, setOriginalPriceEgp] = useState('800');
  const [discountedPriceEgp, setDiscountedPriceEgp] = useState('600');
  const [unitLabelAr, setUnitLabelAr] = useState('علبتان (توفير خاص)');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [bannerFileId, setBannerFileId] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; msg: string } | null>(null);

  const openNew = () => {
    setEditing(null);
    setTitleAr('');
    setSlug('');
    setDescriptionAr('');
    setOfferType('BUNDLE');
    setProductId(snapshot.products[0]?.productId ?? 'prod-creatine-oneshot');
    setQuantity('2');
    setOriginalPriceEgp('800');
    setDiscountedPriceEgp('600');
    setUnitLabelAr('عرض خاص');
    setStartDate('');
    setEndDate('');
    setImageUrl('');
    setBannerFileId('');
    setIsActive(true);
    setModalOpen(true);
  };

  const openEdit = (off: AdminOffer) => {
    setEditing(off);
    setTitleAr(off.titleAr);
    setSlug(off.slug);
    setDescriptionAr(off.descriptionAr);
    setOfferType(off.offerType);
    setProductId(off.bundleItems[0]?.productId ?? snapshot.products[0]?.productId ?? '');
    setQuantity(String(off.bundleItems[0]?.quantity ?? 1));
    setOriginalPriceEgp(String(off.originalPriceEgp));
    setDiscountedPriceEgp(String(off.discountedPriceEgp));
    setUnitLabelAr(off.unitLabelAr ?? '');
    setStartDate(off.startDate ? off.startDate.slice(0, 10) : '');
    setEndDate(off.endDate ? off.endDate.slice(0, 10) : '');
    setImageUrl(off.imageUrl ?? '');
    setBannerFileId(off.bannerFileId ?? '');
    setIsActive(off.isActive);
    setModalOpen(true);
  };

  const handleBannerUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const uploaded = await adminApi.uploadCatalogMedia(file, 'BANNERS');
      setImageUrl(uploaded.proxyUrl);
      setBannerFileId(uploaded.fileId);
      setNotice({ ok: true, msg: 'تم رفع بانر العرض إلى مجلد BANNERS بنجاح.' });
    } catch (err) {
      setNotice({ ok: false, msg: err instanceof Error ? err.message : 'تعذر رفع البانر.' });
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const payload = {
        titleAr: titleAr.trim(),
        titleBoldPart: titleAr.trim(),
        titleLightPart: '',
        slug: (slug || titleAr).trim().toLowerCase().replace(/\s+/g, '-'),
        descriptionAr: descriptionAr.trim(),
        offerType,
        bundleItems: [{ productId, quantity: Math.max(1, Number(quantity)) }],
        originalPriceEgp: Number(originalPriceEgp),
        discountedPriceEgp: Number(discountedPriceEgp),
        imageUrl: imageUrl.trim() || undefined,
        bannerFileId: bannerFileId.trim() || undefined,
        unitLabelAr: unitLabelAr.trim() || undefined,
        startDate: startDate ? `${startDate}T00:00:00.000Z` : null,
        endDate: endDate ? `${endDate}T23:59:59.000Z` : null,
        isActive,
      };
      if (editing) {
        await adminApi.updateOffer(editing.offerId, payload);
        setNotice({ ok: true, msg: 'تم تحديث العرض والخصم بنجاح.' });
      } else {
        await adminApi.createOffer(payload);
        setNotice({ ok: true, msg: 'تم إنشاء العرض الجديد وتفعيله بنجاح.' });
      }
      setModalOpen(false);
      await refreshData();
    } catch (err) {
      setNotice({ ok: false, msg: err instanceof Error ? err.message : 'تعذر حفظ العرض.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-[22px] border border-border-hairline bg-white p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-medium tracking-[0.12em] text-ink-muted uppercase">
            PROMOTIONS
          </p>
          <h2 className="text-2xl font-semibold text-ink-primary">إدارة العروض والباقات</h2>
          <p className="text-xs sm:text-sm text-ink-secondary">
            التحكم في باقات التوفير، نسب الخصم المحسوبة على الخادم، وتواريخ البداية والنهاية.
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-2 rounded-full bg-apex-obsidian px-5 py-2.5 text-xs font-semibold text-bg-commerce cursor-pointer"
        >
          <Plus className="h-4 w-4 text-apex-gold" />
          إنشاء عرض جديد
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

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {snapshot.offers.map((off) => {
          const thumbSrc = resolveAdminMediaUrl(off.imageUrl) || ADMIN_MEDIA_FALLBACK_SVG;
          return (
            <div
              key={off.offerId}
              className="rounded-[22px] border border-border-hairline bg-white p-5 space-y-3 text-xs"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <img
                    src={thumbSrc}
                    alt={off.titleAr}
                    loading="lazy"
                    onError={(e) => {
                      if (e.currentTarget.src !== ADMIN_MEDIA_FALLBACK_SVG) {
                        e.currentTarget.src = ADMIN_MEDIA_FALLBACK_SVG;
                      }
                    }}
                    className="h-16 w-16 shrink-0 rounded-xl border border-border-hairline bg-bg-commerce object-cover"
                  />
                  <div>
                    <h3 className="text-base font-semibold text-ink-primary">{off.titleAr}</h3>
                    <p className="text-ink-secondary mt-1">{off.descriptionAr}</p>
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                    off.isActive
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-neutral-200 text-neutral-700'
                  }`}
                >
                  {off.isActive ? 'نشط' : 'متوقف'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 font-medium">
                <span>السعر المخفّض: {formatEgp(off.discountedPriceEgp)}</span>
                <span className="line-through text-ink-muted">
                  {formatEgp(off.originalPriceEgp)}
                </span>
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-amber-900">
                  خصم {off.discountPercentage}%
                </span>
              </div>
              <div className="flex gap-2 pt-2 border-t border-border-hairline">
                <button
                  type="button"
                  onClick={() => openEdit(off)}
                  className="inline-flex items-center gap-1 rounded-full border border-border-hairline px-3 py-1 cursor-pointer"
                >
                  <Edit3 className="h-3.5 w-3.5" /> تعديل
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void adminApi
                      .deleteOffer(off.offerId)
                      .then(() => refreshData())
                      .then(() => setNotice({ ok: true, msg: 'تم حذف العرض بنجاح.' }))
                      .catch((err) =>
                        setNotice({ ok: false, msg: err instanceof Error ? err.message : 'خطأ' }),
                      );
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-red-200 text-red-700 px-3 py-1 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" /> حذف
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {modalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={(e) => void handleSubmit(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl rounded-[24px] border border-border-hairline bg-white p-6 space-y-4 text-xs max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-border-hairline pb-3">
              <h3 className="text-base font-bold">{editing ? 'تعديل العرض' : 'عرض جديد'}</h3>
              <button type="button" onClick={() => setModalOpen(false)} className="cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                required
                placeholder="عنوان العرض"
                value={titleAr}
                onChange={(e) => setTitleAr(e.target.value)}
                className="sm:col-span-2 rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
              />
              <input
                required
                placeholder="Slug (مثال: winter-bundle)"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                dir="ltr"
                className="rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
              />
              <select
                value={offerType}
                onChange={(e) => setOfferType(e.target.value as 'BUNDLE' | 'PRODUCT_DISCOUNT')}
                className="rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
              >
                <option value="BUNDLE">باكدج توفير (Bundle)</option>
                <option value="PRODUCT_DISCOUNT">خصم منتج مباشر</option>
              </select>
              <select
                value={productId}
                onChange={(e) => setProductId(e.target.value)}
                className="rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
              >
                {snapshot.products.map((p) => (
                  <option key={p.productId} value={p.productId}>
                    {p.nameAr}
                  </option>
                ))}
              </select>
              <input
                required
                type="number"
                min={1}
                placeholder="الكمية في العرض"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
              />
              <input
                required
                type="number"
                placeholder="السعر الأصلي (ج.م)"
                value={originalPriceEgp}
                onChange={(e) => setOriginalPriceEgp(e.target.value)}
                className="rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
              />
              <input
                required
                type="number"
                placeholder="السعر بعد الخصم (ج.م)"
                value={discountedPriceEgp}
                onChange={(e) => setDiscountedPriceEgp(e.target.value)}
                className="rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
              />
              <div>
                <label className="text-[11px] text-ink-muted block mb-1">تاريخ البدء</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
                />
              </div>
              <div>
                <label className="text-[11px] text-ink-muted block mb-1">تاريخ الانتهاء</label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
                />
              </div>
              <textarea
                required
                rows={2}
                placeholder="وصف العرض"
                value={descriptionAr}
                onChange={(e) => setDescriptionAr(e.target.value)}
                className="sm:col-span-2 rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 rounded-full border border-border-hairline bg-bg-commerce px-3 py-1.5 cursor-pointer">
                <Upload className="h-3.5 w-3.5" />
                <span>رفع بانر العرض على Drive</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => void handleBannerUpload(e)}
                  className="sr-only"
                />
              </label>
              {imageUrl ? (
                <img
                  src={resolveAdminMediaUrl(imageUrl)}
                  alt=""
                  className="h-12 w-16 rounded-lg object-cover border"
                />
              ) : null}
            </div>

            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
              />
              العرض مفعّل
            </label>

            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-full bg-apex-obsidian py-2.5 text-sm font-semibold text-white cursor-pointer"
            >
              {saving ? 'جاري الحفظ...' : 'حفظ العرض'}
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
