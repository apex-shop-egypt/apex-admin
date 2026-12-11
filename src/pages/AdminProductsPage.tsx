import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Archive, Edit3, Images, Plus, Star, Trash2, Upload, X } from 'lucide-react';
import { useAdminData } from '@/contexts/AdminDataContext';
import { ADMIN_MEDIA_FALLBACK_SVG, adminApi, resolveAdminMediaUrl } from '@/services/adminApi';
import type { AdminProduct, ProductImage } from '@/types/admin';
import { formatEgp } from '@/utils/format';

export function AdminProductsPage() {
  const { snapshot, refreshData } = useAdminData();
  const [editing, setEditing] = useState<AdminProduct | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const [nameAr, setNameAr] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [slug, setSlug] = useState('');
  const [shortDescriptionAr, setShortDescriptionAr] = useState('');
  const [descriptionAr, setDescriptionAr] = useState('');
  const [benefitsText, setBenefitsText] = useState('');
  const [instructionsText, setInstructionsText] = useState('');
  const [originalPriceEgp, setOriginalPriceEgp] = useState('400');
  const [discountPriceEgp, setDiscountPriceEgp] = useState('');
  const [sku, setSku] = useState('');
  const [unitLabelAr, setUnitLabelAr] = useState('');
  const [stockQuantity, setStockQuantity] = useState('25');
  const [lowStockThreshold, setLowStockThreshold] = useState('5');
  const [categoryId, setCategoryId] = useState(
    snapshot.categories[0]?.categoryId ?? 'cat-performance',
  );
  const [isActive, setIsActive] = useState(true);
  const [isFeatured, setIsFeatured] = useState(true);
  const [images, setImages] = useState<ProductImage[]>([]);

  const [uploadingImg, setUploadingImg] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; msg: string } | null>(null);

  const openCreateModal = () => {
    setEditing(null);
    setNameAr('');
    setNameEn('');
    setSlug('');
    setShortDescriptionAr('');
    setDescriptionAr('');
    setBenefitsText('');
    setInstructionsText('');
    setOriginalPriceEgp('350');
    setDiscountPriceEgp('');
    setSku(`APX-${Math.floor(100 + Math.random() * 899)}`);
    setUnitLabelAr('عبوة واحدة');
    setStockQuantity('20');
    setLowStockThreshold('5');
    setCategoryId(snapshot.categories[0]?.categoryId ?? 'cat-performance');
    setIsActive(true);
    setIsFeatured(true);
    setImages([]);
    setModalOpen(true);
  };

  const openEditModal = (p: AdminProduct) => {
    setEditing(p);
    setNameAr(p.nameAr);
    setNameEn(p.nameEn);
    setSlug(p.slug);
    setShortDescriptionAr(p.shortDescriptionAr);
    setDescriptionAr(p.descriptionAr);
    setBenefitsText((p.benefitsAr ?? []).join('\n'));
    setInstructionsText((p.instructionsAr ?? []).join('\n'));
    setOriginalPriceEgp(String(p.originalPriceEgp));
    setDiscountPriceEgp(p.discountPriceEgp !== null ? String(p.discountPriceEgp) : '');
    setSku(p.sku);
    setUnitLabelAr(p.unitLabelAr);
    setStockQuantity(String(p.stockQuantity));
    setLowStockThreshold(String(p.lowStockThreshold));
    setCategoryId(p.categoryId);
    setIsActive(p.isActive);
    setIsFeatured(p.isFeatured);
    setImages(p.images ?? []);
    setModalOpen(true);
  };

  const handleUploadImage = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setUploadingImg(true);
    setNotice(null);
    try {
      for (const file of files) {
        const res = await adminApi.uploadCatalogMedia(file, 'PRODUCTS');
        setImages((prev) => [
          ...prev,
          {
            fileId: res.fileId,
            url: res.proxyUrl,
            altAr: nameAr || 'صورة منتج APEX',
            isPrimary: prev.length === 0,
            sortOrder: prev.length + 1,
          },
        ]);
      }
      setNotice({ ok: true, msg: 'تم رفع الصور بأمان إلى Google Drive وربطها بالمنتج.' });
    } catch (err) {
      setNotice({ ok: false, msg: err instanceof Error ? err.message : 'فشل رفع الصورة.' });
    } finally {
      setUploadingImg(false);
    }
  };

  const handleSaveProduct = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const payload = {
        nameAr: nameAr.trim(),
        nameEn: (nameEn || nameAr).trim(),
        titleBoldPart: nameAr.trim(),
        titleLightPart: '',
        slug: (slug || nameEn || nameAr).trim().toLowerCase().replace(/\s+/g, '-'),
        shortDescriptionAr: shortDescriptionAr.trim(),
        descriptionAr: descriptionAr.trim(),
        benefitsAr: benefitsText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        instructionsAr: instructionsText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        specs: editing?.specs ?? [],
        images,
        originalPriceEgp: Number(originalPriceEgp),
        discountPriceEgp: discountPriceEgp.trim() ? Number(discountPriceEgp) : null,
        sku: sku.trim(),
        unitLabelAr: unitLabelAr.trim(),
        stockQuantity: Number(stockQuantity),
        lowStockThreshold: Number(lowStockThreshold),
        categoryId,
        isActive,
        isFeatured,
      };
      if (editing) {
        await adminApi.updateProduct(editing.productId, payload);
        setNotice({ ok: true, msg: 'تم تحديث بيانات المنتج وتسعيره بنجاح.' });
      } else {
        await adminApi.createProduct(payload);
        setNotice({ ok: true, msg: 'تمت إضافة المنتج الجديد ونشره في المتجر دون أي تعديل للكود!' });
      }
      setModalOpen(false);
      await refreshData();
    } catch (err) {
      setNotice({ ok: false, msg: err instanceof Error ? err.message : 'تعذر حفظ المنتج.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-[22px] border border-border-hairline bg-white p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-medium tracking-[0.12em] text-ink-muted uppercase">
            CATALOG
          </p>
          <h2 className="text-2xl font-semibold text-ink-primary">إدارة المنتجات</h2>
          <p className="text-xs sm:text-sm text-ink-secondary">
            إضافة عدد غير محدود من المنتجات ورفع صورها مباشرة إلى Google Drive وتعديل الأسعار
            والمخزون.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 rounded-full bg-apex-obsidian px-5 py-2.5 text-xs font-semibold text-bg-commerce cursor-pointer"
        >
          <Plus className="h-4 w-4 text-apex-gold" />
          إضافة منتج جديد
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
        {snapshot.products.map((p) => {
          const primaryImg = p.images.find((img) => img.isPrimary) ?? p.images[0];
          const thumbSrc = resolveAdminMediaUrl(primaryImg?.url) || ADMIN_MEDIA_FALLBACK_SVG;
          return (
            <article
              key={p.productId}
              className="rounded-[22px] border border-border-hairline bg-white p-5 flex gap-4 items-start"
            >
              <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-2xl border border-border-hairline bg-bg-commerce">
                <img
                  src={thumbSrc}
                  alt={p.nameAr}
                  loading="lazy"
                  onError={(e) => {
                    if (e.currentTarget.src !== ADMIN_MEDIA_FALLBACK_SVG) {
                      e.currentTarget.src = ADMIN_MEDIA_FALLBACK_SVG;
                    }
                  }}
                  className="h-full w-full object-cover"
                />
                {p.images.length > 1 ? (
                  <span className="absolute bottom-1.5 start-1.5 inline-flex items-center gap-1 rounded-full bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    <Images className="h-2.5 w-2.5" />
                    {p.images.length}
                  </span>
                ) : null}
              </div>
              <div className="flex-1 space-y-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-semibold text-ink-primary">{p.nameAr}</h3>
                  {p.isFeatured ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                      <Star className="h-3 w-3" /> مميز
                    </span>
                  ) : null}
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      p.isActive
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-neutral-200 text-neutral-700'
                    }`}
                  >
                    {p.isActive ? 'نشط' : 'مؤرشف'}
                  </span>
                </div>
                <p className="text-ink-secondary line-clamp-2">{p.shortDescriptionAr}</p>
                <div className="flex flex-wrap items-center gap-3 font-medium">
                  <span>السعر: {formatEgp(p.priceEgp)}</span>
                  <span>المتاح: {p.stockQuantity}</span>
                  <span>محجوز: {p.reservedQuantity}</span>
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => openEditModal(p)}
                    className="inline-flex items-center gap-1 rounded-full border border-border-hairline px-3 py-1 hover:bg-bg-commerce cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5" /> تعديل
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void adminApi
                        .toggleProductArchive(p.productId)
                        .then(() => refreshData())
                        .then(() =>
                          setNotice({ ok: true, msg: 'تم تحديث حالة تفعيل المنتج بنجاح.' }),
                        )
                        .catch((err) =>
                          setNotice({ ok: false, msg: err instanceof Error ? err.message : 'خطأ' }),
                        );
                    }}
                    className="inline-flex items-center gap-1 rounded-full border border-border-hairline px-3 py-1 hover:bg-bg-commerce cursor-pointer"
                  >
                    <Archive className="h-3.5 w-3.5" /> {p.isActive ? 'أرشفة' : 'تفعيل'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!window.confirm(`هل تريد حذف المنتج "${p.nameAr}" نهائياً من النظام؟`)) {
                        return;
                      }
                      void adminApi
                        .deleteProduct(p.productId)
                        .then(() => refreshData())
                        .then(() =>
                          setNotice({ ok: true, msg: `تم حذف المنتج "${p.nameAr}" نهائياً.` }),
                        )
                        .catch((err) =>
                          setNotice({
                            ok: false,
                            msg: err instanceof Error ? err.message : 'تعذر الحذف',
                          }),
                        );
                    }}
                    className="inline-flex items-center gap-1 rounded-full border border-red-200 px-3 py-1 text-red-700 hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> حذف نهائي
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {modalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 overflow-y-auto"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={(e) => void handleSaveProduct(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-[24px] border border-border-hairline bg-white p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-border-hairline pb-3">
              <h3 className="text-base font-bold">
                {editing ? `تعديل: ${editing.nameAr}` : 'إضافة منتج جديد للمتجر'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-full bg-bg-commerce p-2 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                required
                placeholder="اسم المنتج بالعربية"
                value={nameAr}
                onChange={(e) => setNameAr(e.target.value)}
                className="rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
              />
              <input
                required
                placeholder="اسم المنتج بالإنجليزية"
                value={nameEn}
                onChange={(e) => setNameEn(e.target.value)}
                dir="ltr"
                className="rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
              />
              <input
                required
                placeholder="Slug (مثال: apex-whey-isolate)"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                dir="ltr"
                className="rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
              />
              <input
                required
                placeholder="SKU (مثال: APX-03)"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                dir="ltr"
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
                type="number"
                placeholder="سعر بعد الخصم (اختياري)"
                value={discountPriceEgp}
                onChange={(e) => setDiscountPriceEgp(e.target.value)}
                className="rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
              />
              <input
                required
                type="number"
                placeholder="الكمية بالمخزون"
                value={stockQuantity}
                onChange={(e) => setStockQuantity(e.target.value)}
                className="rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
              />
              <input
                required
                placeholder="وصف الوحدة (مثال: علبة 300 جم)"
                value={unitLabelAr}
                onChange={(e) => setUnitLabelAr(e.target.value)}
                className="rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
              />
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="sm:col-span-2 rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
              >
                {snapshot.categories.map((c) => (
                  <option key={c.categoryId} value={c.categoryId}>
                    {c.nameAr}
                  </option>
                ))}
              </select>
              <input
                required
                placeholder="وصف مختصر يظهر في كارت المنتج"
                value={shortDescriptionAr}
                onChange={(e) => setShortDescriptionAr(e.target.value)}
                className="sm:col-span-2 rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
              />
              <textarea
                required
                rows={3}
                placeholder="الوصف الكامل للمنتج"
                value={descriptionAr}
                onChange={(e) => setDescriptionAr(e.target.value)}
                className="sm:col-span-2 rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
              />
              <textarea
                rows={3}
                placeholder="الفوائد (كل فائدة في سطر)"
                value={benefitsText}
                onChange={(e) => setBenefitsText(e.target.value)}
                className="rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
              />
              <textarea
                rows={3}
                placeholder="طريقة الاستخدام (كل خطوة في سطر)"
                value={instructionsText}
                onChange={(e) => setInstructionsText(e.target.value)}
                className="rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
              />
            </div>

            <div className="space-y-2 border-t border-border-hairline pt-3">
              <label className="inline-flex items-center gap-2 rounded-full border border-border-hairline bg-bg-commerce px-4 py-2 font-medium cursor-pointer">
                <Upload className="h-3.5 w-3.5" />
                <span>
                  {uploadingImg ? 'جاري الرفع لـ Drive...' : 'رفع صور المنتج لـ Google Drive'}
                </span>
                <input
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => void handleUploadImage(e)}
                  className="sr-only"
                />
              </label>
              <div className="flex flex-wrap gap-2">
                {images.map((img, i) => (
                  <div key={`${img.fileId}-${i}`} className="relative">
                    <img
                      src={resolveAdminMediaUrl(img.url)}
                      alt=""
                      className="h-16 w-16 rounded-xl border border-border-hairline object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setImages((prev) => prev.filter((_, idx) => idx !== i))}
                      className="absolute -top-1.5 -end-1.5 rounded-full bg-red-600 text-white p-0.5 cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-4">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                />
                منتج نشط بالمتجر
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={isFeatured}
                  onChange={(e) => setIsFeatured(e.target.checked)}
                />
                عرض في المميزة
              </label>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-full bg-apex-obsidian py-3 text-sm font-semibold text-bg-commerce cursor-pointer disabled:opacity-50"
            >
              {saving ? 'جاري الحفظ...' : 'حفظ ونشر المنتج'}
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
