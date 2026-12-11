import { useEffect, useState, type FormEvent } from 'react';
import { FolderLock, Save, Truck, Wallet } from 'lucide-react';
import { useAdminData } from '@/contexts/AdminDataContext';
import { adminApi } from '@/services/adminApi';
import type { PaymentAccountConfig } from '@/types/admin';

export function AdminSettingsPage() {
  const { snapshot, refreshData } = useAdminData();

  const [storeName, setStoreName] = useState(snapshot.publicSettings.storeName);
  const [taglineAr, setTaglineAr] = useState(snapshot.publicSettings.taglineAr);
  const [aboutShortAr, setAboutShortAr] = useState(snapshot.publicSettings.aboutShortAr);
  const [aboutFullAr, setAboutFullAr] = useState(snapshot.publicSettings.aboutFullAr);
  const [contactEmail, setContactEmail] = useState(snapshot.publicSettings.contactEmail);
  const [contactPhone, setContactPhone] = useState(snapshot.publicSettings.contactPhone ?? '');
  const [whatsappNumber, setWhatsappNumber] = useState(
    snapshot.publicSettings.whatsappNumber ?? '',
  );
  const [beniSuefWestEgp, setBeniSuefWestEgp] = useState(
    String(snapshot.publicSettings.shippingZones.beniSuefWestEgp),
  );
  const [beniSuefEastEgp, setBeniSuefEastEgp] = useState(
    String(snapshot.publicSettings.shippingZones.beniSuefEastEgp),
  );
  const [otherGovEgp, setOtherGovEgp] = useState(
    String(snapshot.publicSettings.shippingZones.otherGovernoratesEgp),
  );
  const [codEnabled, setCodEnabled] = useState(snapshot.publicSettings.codEnabled);
  const [estimatedDeliveryAr, setEstimatedDeliveryAr] = useState(
    snapshot.publicSettings.estimatedDeliveryAr,
  );
  const [returnPolicySummaryAr, setReturnPolicySummaryAr] = useState(
    snapshot.publicSettings.returnPolicySummaryAr,
  );
  const [paymentAccounts, setPaymentAccounts] = useState<PaymentAccountConfig[]>(
    snapshot.publicSettings.paymentAccounts,
  );

  const [productsFolderId, setProductsFolderId] = useState(
    snapshot.privateSettings.driveFolders.productsFolderId,
  );
  const [bannersFolderId, setBannersFolderId] = useState(
    snapshot.privateSettings.driveFolders.bannersFolderId,
  );
  const [paymentProofsFolderId, setPaymentProofsFolderId] = useState(
    snapshot.privateSettings.driveFolders.paymentProofsFolderId,
  );

  const [savingPub, setSavingPub] = useState(false);
  const [savingPriv, setSavingPriv] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; msg: string } | null>(null);

  useEffect(() => {
    const p = snapshot.publicSettings;
    setStoreName(p.storeName);
    setTaglineAr(p.taglineAr);
    setAboutShortAr(p.aboutShortAr);
    setAboutFullAr(p.aboutFullAr);
    setContactEmail(p.contactEmail);
    setContactPhone(p.contactPhone ?? '');
    setWhatsappNumber(p.whatsappNumber ?? '');
    setBeniSuefWestEgp(String(p.shippingZones.beniSuefWestEgp));
    setBeniSuefEastEgp(String(p.shippingZones.beniSuefEastEgp));
    setOtherGovEgp(String(p.shippingZones.otherGovernoratesEgp));
    setCodEnabled(p.codEnabled);
    setEstimatedDeliveryAr(p.estimatedDeliveryAr);
    setReturnPolicySummaryAr(p.returnPolicySummaryAr);
    setPaymentAccounts(p.paymentAccounts);

    setProductsFolderId(snapshot.privateSettings.driveFolders.productsFolderId);
    setBannersFolderId(snapshot.privateSettings.driveFolders.bannersFolderId);
    setPaymentProofsFolderId(snapshot.privateSettings.driveFolders.paymentProofsFolderId);
  }, [snapshot.publicSettings, snapshot.privateSettings]);

  const handleSavePublic = async (e: FormEvent) => {
    e.preventDefault();
    setSavingPub(true);
    setNotice(null);
    try {
      const west = Number(beniSuefWestEgp);
      const east = Number(beniSuefEastEgp);
      const other = Number(otherGovEgp);
      await adminApi.savePublicSettings({
        storeName: storeName.trim(),
        taglineAr: taglineAr.trim(),
        aboutShortAr: aboutShortAr.trim(),
        aboutFullAr: aboutFullAr.trim(),
        contactEmail: contactEmail.trim(),
        contactPhone: contactPhone.trim() || null,
        whatsappNumber: whatsappNumber.trim() || null,
        shippingFeeEgp: other,
        shippingZones: {
          beniSuefWestEgp: west,
          beniSuefEastEgp: east,
          otherGovernoratesEgp: other,
        },
        codEnabled,
        estimatedDeliveryAr: estimatedDeliveryAr.trim(),
        returnPolicySummaryAr: returnPolicySummaryAr.trim(),
        paymentAccounts,
        socialLinks: snapshot.publicSettings.socialLinks,
      });
      setNotice({ ok: true, msg: 'تم حفظ إعدادات المتجر والدفع والشحن بنجاح.' });
      await refreshData();
    } catch (err) {
      setNotice({ ok: false, msg: err instanceof Error ? err.message : 'تعذر حفظ الإعدادات.' });
    } finally {
      setSavingPub(false);
    }
  };

  const handleSavePrivate = async (e: FormEvent) => {
    e.preventDefault();
    setSavingPriv(true);
    setNotice(null);
    try {
      await adminApi.savePrivateSettings({
        driveFolders: {
          productsFolderId: productsFolderId.trim(),
          bannersFolderId: bannersFolderId.trim(),
          paymentProofsFolderId: paymentProofsFolderId.trim(),
        },
        lowStockDefaultThreshold: snapshot.privateSettings.lowStockDefaultThreshold,
        emailNotificationsEnabled: snapshot.privateSettings.emailNotificationsEnabled,
      });
      setNotice({ ok: true, msg: 'تم تحديث معرفات مجلدات Google Drive بنجاح.' });
      await refreshData();
    } catch (err) {
      setNotice({
        ok: false,
        msg: err instanceof Error ? err.message : 'تعذر حفظ إعدادات Drive.',
      });
    } finally {
      setSavingPriv(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-[22px] border border-border-hairline bg-white p-6 space-y-2">
        <p className="text-[11px] font-medium tracking-[0.12em] text-ink-muted uppercase">
          SETTINGS
        </p>
        <h2 className="text-2xl font-semibold text-ink-primary">إعدادات المتجر والدفع والشحن</h2>
        <p className="text-xs sm:text-sm text-ink-secondary">
          تحديث أرقام المحفظة وإنستا باي، تفعيل الدفع عند الاستلام، أسعار شحن بني سويف (غرب 30 ج.م ·
          شرق 55 ج.م) وباقي المحافظات (80 ج.م)، ومعرفات Google Drive.
        </p>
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

      <form
        onSubmit={(e) => void handleSavePublic(e)}
        className="rounded-[22px] border border-border-hairline bg-white p-6 space-y-5 text-xs"
      >
        <h3 className="text-sm font-semibold text-ink-primary flex items-center gap-2">
          <Truck className="h-4 w-4 text-apex-gold-deep" />
          <span>بيانات المتجر والشحن والسياسات</span>
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div>
            <label className="mb-1 block text-ink-muted">اسم المتجر</label>
            <input
              required
              value={storeName}
              onChange={(e) => setStoreName(e.target.value)}
              className="w-full rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
            />
          </div>
          <div>
            <label className="mb-1 block text-ink-muted">البريد الرسمي</label>
            <input
              required
              type="email"
              dir="ltr"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              className="w-full rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
            />
          </div>
          <div>
            <label className="mb-1 block text-ink-muted">رقم الواتساب للإدارة</label>
            <input
              dir="ltr"
              placeholder="010XXXXXXXX"
              value={whatsappNumber}
              onChange={(e) => setWhatsappNumber(e.target.value)}
              className="w-full rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
            />
          </div>
          <div>
            <label className="mb-1 block text-ink-muted">شحن بني سويف غرب (ج.م)</label>
            <input
              required
              type="number"
              value={beniSuefWestEgp}
              onChange={(e) => setBeniSuefWestEgp(e.target.value)}
              className="w-full rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
            />
          </div>
          <div>
            <label className="mb-1 block text-ink-muted">شحن بني سويف شرق (ج.م)</label>
            <input
              required
              type="number"
              value={beniSuefEastEgp}
              onChange={(e) => setBeniSuefEastEgp(e.target.value)}
              className="w-full rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
            />
          </div>
          <div>
            <label className="mb-1 block text-ink-muted">شحن باقي المحافظات (ج.م)</label>
            <input
              required
              type="number"
              value={otherGovEgp}
              onChange={(e) => setOtherGovEgp(e.target.value)}
              className="w-full rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <label className="inline-flex items-center gap-2 font-medium text-ink-primary">
              <input
                type="checkbox"
                checked={codEnabled}
                onChange={(e) => setCodEnabled(e.target.checked)}
              />
              تفعيل خيار الدفع عند الاستلام (COD) في المتجر
            </label>
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <label className="mb-1 block text-ink-muted">وصف الشحن المتوقع</label>
            <input
              required
              value={estimatedDeliveryAr}
              onChange={(e) => setEstimatedDeliveryAr(e.target.value)}
              className="w-full rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <label className="mb-1 block text-ink-muted">سياسة الاسترجاع</label>
            <textarea
              rows={2}
              value={returnPolicySummaryAr}
              onChange={(e) => setReturnPolicySummaryAr(e.target.value)}
              className="w-full rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
            />
          </div>
        </div>

        <div className="border-t border-border-hairline pt-4 space-y-3">
          <h4 className="font-semibold text-ink-primary flex items-center gap-2">
            <Wallet className="h-4 w-4 text-apex-gold-deep" />
            <span>حسابات الاستلام الإلكتروني</span>
          </h4>
          {paymentAccounts.map((acc, idx) => (
            <div
              key={acc.id}
              className="grid grid-cols-1 sm:grid-cols-4 gap-2 rounded-xl bg-bg-commerce p-3"
            >
              <input
                value={acc.number}
                dir="ltr"
                onChange={(e) =>
                  setPaymentAccounts((prev) =>
                    prev.map((a, i) => (i === idx ? { ...a, number: e.target.value } : a)),
                  )
                }
                className="rounded-lg border border-border-hairline bg-white px-2.5 py-1.5 font-semibold"
              />
              <input
                value={acc.recipientName}
                onChange={(e) =>
                  setPaymentAccounts((prev) =>
                    prev.map((a, i) => (i === idx ? { ...a, recipientName: e.target.value } : a)),
                  )
                }
                className="rounded-lg border border-border-hairline bg-white px-2.5 py-1.5"
              />
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={acc.supportsInstaPay}
                    onChange={(e) =>
                      setPaymentAccounts((prev) =>
                        prev.map((a, i) =>
                          i === idx ? { ...a, supportsInstaPay: e.target.checked } : a,
                        ),
                      )
                    }
                  />
                  إنستا باي
                </label>
                <label className="inline-flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={acc.supportsWallet}
                    onChange={(e) =>
                      setPaymentAccounts((prev) =>
                        prev.map((a, i) =>
                          i === idx ? { ...a, supportsWallet: e.target.checked } : a,
                        ),
                      )
                    }
                  />
                  محفظة
                </label>
              </div>
              <label className="inline-flex items-center gap-1 justify-end">
                <input
                  type="checkbox"
                  checked={acc.isActive}
                  onChange={(e) =>
                    setPaymentAccounts((prev) =>
                      prev.map((a, i) => (i === idx ? { ...a, isActive: e.target.checked } : a)),
                    )
                  }
                />
                نشط
              </label>
            </div>
          ))}
        </div>

        <button
          type="submit"
          disabled={savingPub}
          className="inline-flex items-center gap-2 rounded-full bg-apex-obsidian px-6 py-2.5 text-xs font-semibold text-bg-commerce cursor-pointer"
        >
          <Save className="h-3.5 w-3.5 text-apex-gold" />
          {savingPub ? 'جاري الحفظ...' : 'حفظ الإعدادات العامة'}
        </button>
      </form>

      <form
        onSubmit={(e) => void handleSavePrivate(e)}
        className="rounded-[22px] border border-border-hairline bg-white p-6 space-y-4 text-xs"
      >
        <h3 className="text-sm font-semibold text-ink-primary flex items-center gap-2">
          <FolderLock className="h-4 w-4 text-apex-gold-deep" />
          <span>مجلدات Google Drive (محمية للأدمن فقط)</span>
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="mb-1 block text-ink-muted">مجلد المنتجات (PRODUCTS)</label>
            <input
              required
              dir="ltr"
              value={productsFolderId}
              onChange={(e) => setProductsFolderId(e.target.value)}
              className="w-full rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
            />
          </div>
          <div>
            <label className="mb-1 block text-ink-muted">مجلد البانرات (BANNERS)</label>
            <input
              required
              dir="ltr"
              value={bannersFolderId}
              onChange={(e) => setBannersFolderId(e.target.value)}
              className="w-full rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
            />
          </div>
          <div>
            <label className="mb-1 block text-ink-muted">مجلد إيصالات الدفع (خاص)</label>
            <input
              required
              dir="ltr"
              value={paymentProofsFolderId}
              onChange={(e) => setPaymentProofsFolderId(e.target.value)}
              className="w-full rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
            />
          </div>
        </div>
        <button
          type="submit"
          disabled={savingPriv}
          className="inline-flex items-center gap-2 rounded-full border border-apex-obsidian px-5 py-2 text-xs font-semibold text-ink-primary hover:bg-bg-commerce cursor-pointer"
        >
          <Save className="h-3.5 w-3.5" />
          {savingPriv ? 'جاري التحديث...' : 'حفظ معرفات Drive'}
        </button>
      </form>
    </div>
  );
}
