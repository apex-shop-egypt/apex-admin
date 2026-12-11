import { useMemo, useState } from 'react';
import {
  Banknote,
  CheckCircle2,
  CreditCard,
  Eye,
  MessageCircle,
  RefreshCw,
  Search,
  Trash2,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import { useAdminData } from '@/contexts/AdminDataContext';
import { adminApi } from '@/services/adminApi';
import type { AdminOrder, OrderStatus } from '@/types/admin';
import { ORDER_STATUS_LABELS_AR } from '@/utils/adminMetrics';
import { cn, formatEgp } from '@/utils/format';

function buildWhatsAppLink(phone: string, orderNumber: string): string {
  const digits = phone.replace(/[^0-9]/g, '');
  const intl = digits.startsWith('0') ? `2${digits}` : digits;
  const msg = encodeURIComponent(
    `أهلاً بك من متجر APEX! نؤكد معك طلبك رقم ${orderNumber} بنظام الدفع عند الاستلام قبل التجهيز والشحن.`,
  );
  return `https://wa.me/${intl}?text=${msg}`;
}

export function AdminOrdersPage() {
  const { isLiveFirebase, status } = useAdminAuth();
  const { snapshot, isLoading, refreshData } = useAdminData();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | OrderStatus>('ALL');
  const [paymentFilter, setPaymentFilter] = useState<'ALL' | 'COD' | 'ELECTRONIC'>('ALL');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');

  const [selectedOrder, setSelectedOrder] = useState<AdminOrder | null>(null);
  const [proofUrl, setProofUrl] = useState<string | null>(null);
  const [proofLoading, setProofLoading] = useState(false);
  const [proofError, setProofError] = useState<string | null>(null);

  const [rejectReason, setRejectReason] = useState('');
  const [internalNotes, setInternalNotes] = useState('');
  const [carrier, setCarrier] = useState('Bosta Express');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [shippingNote, setShippingNote] = useState('');
  const [busyAction, setBusyAction] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = snapshot.orders.filter((o) => {
      if (statusFilter !== 'ALL' && o.orderStatus !== statusFilter) return false;
      if (paymentFilter !== 'ALL' && o.paymentType !== paymentFilter) return false;
      if (!q) return true;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerSnapshot.email.toLowerCase().includes(q) ||
        o.shippingAddress.phone.toLowerCase().includes(q) ||
        o.shippingAddress.recipientName.toLowerCase().includes(q)
      );
    });
    return sortOrder === 'newest'
      ? list
      : [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }, [snapshot.orders, search, statusFilter, paymentFilter, sortOrder]);

  const openOrderDetail = (ord: AdminOrder) => {
    if (proofUrl) {
      URL.revokeObjectURL(proofUrl);
      setProofUrl(null);
    }
    setProofError(null);
    setRejectReason('');
    setInternalNotes('');
    setTrackingNumber(ord.trackingInfo.trackingNumber ?? '');
    setCarrier(ord.trackingInfo.carrier ?? 'Bosta Express');
    setShippingNote('');
    setSelectedOrder(ord);
  };

  const handleLoadProof = async (ord: AdminOrder) => {
    setProofLoading(true);
    setProofError(null);
    try {
      if (proofUrl) URL.revokeObjectURL(proofUrl);
      const url = await adminApi.fetchPaymentProofBlobUrl(ord.orderId);
      setProofUrl(url);
    } catch (err) {
      setProofError(err instanceof Error ? err.message : 'تعذر عرض صورة إثبات الدفع.');
    } finally {
      setProofLoading(false);
    }
  };

  const runAction = async (fn: () => Promise<AdminOrder>, okMsg: string) => {
    setBusyAction(true);
    setFeedback(null);
    try {
      const updated = await fn();
      setFeedback({ ok: true, msg: okMsg });
      setSelectedOrder(updated);
      await refreshData();
    } catch (err) {
      setFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : 'تعذر تنفيذ الإجراء.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleDeleteOrder = async (ord: AdminOrder) => {
    if (
      !window.confirm(
        `هل تريد حذف الطلب ${ord.orderNumber} نهائياً؟ سيتم استرجاع أي مخزون محجوز وتنظيف الإشعارات وسجل الطلبات.`,
      )
    ) {
      return;
    }
    setBusyAction(true);
    setFeedback(null);
    try {
      await adminApi.deleteOrder(ord.orderId);
      if (selectedOrder?.orderId === ord.orderId) {
        setSelectedOrder(null);
      }
      await refreshData();
      setFeedback({ ok: true, msg: `تم حذف الطلب ${ord.orderNumber} نهائياً من النظام.` });
    } catch (err) {
      setFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : 'تعذر حذف الطلب.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-[22px] border border-border-hairline bg-white p-6 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-medium tracking-[0.12em] text-ink-muted uppercase">
              ORDERS &amp; PAYMENTS
            </p>
            <h2 className="text-2xl font-semibold text-ink-primary">
              إدارة الطلبات ومراجعة إثباتات الدفع
            </h2>
          </div>
          {isLiveFirebase && status === 'authorized' ? (
            <button
              type="button"
              disabled={isLoading}
              onClick={() => void refreshData()}
              className="inline-flex items-center gap-1.5 rounded-full border border-border-hairline bg-bg-commerce px-4 py-2 text-xs font-medium hover:bg-bg-card cursor-pointer"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', isLoading && 'animate-spin')} />
              <span>تحديث ({snapshot.orders.length})</span>
            </button>
          ) : null}
        </div>
        <p className="text-xs sm:text-sm text-ink-secondary">
          فصل طلبات <strong>الدفع عند الاستلام (COD)</strong> للتأكيد عبر واتساب عن طلبات{' '}
          <strong>الدفع الإلكتروني</strong> المزودة بإيصال سري على Google Drive.
        </p>
      </section>

      {/* Filters & Search Bar */}
      <section className="rounded-[20px] border border-border-hairline bg-white p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
          <div className="relative md:col-span-2">
            <Search className="pointer-events-none absolute top-1/2 start-3 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث برقم الطلب، إيميل العميل، أو رقم الهاتف..."
              className="w-full rounded-full border border-border-hairline bg-bg-commerce py-2 ps-9 pe-3"
            />
          </div>
          <select
            aria-label="تصفية حسب نوع الدفع"
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value as typeof paymentFilter)}
            className="rounded-full border border-border-hairline bg-bg-commerce px-3 py-2"
          >
            <option value="ALL">كل أنواع الدفع</option>
            <option value="COD">الدفع عند الاستلام (COD)</option>
            <option value="ELECTRONIC">الدفع الإلكتروني (InstaPay / محفظة)</option>
          </select>
          <select
            aria-label="ترتيب الطلبات"
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value as 'newest' | 'oldest')}
            className="rounded-full border border-border-hairline bg-bg-commerce px-3 py-2"
          >
            <option value="newest">الأحدث أولاً</option>
            <option value="oldest">الأقدم أولاً</option>
          </select>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              'ALL',
              'PENDING',
              'CONFIRMED',
              'PROCESSING',
              'SHIPPED',
              'DELIVERED',
              'REJECTED',
              'CANCELLED',
            ] as const
          ).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={cn(
                'rounded-full px-3 py-1 text-[11px] font-medium cursor-pointer',
                statusFilter === st
                  ? 'bg-apex-obsidian text-white'
                  : 'bg-bg-commerce text-ink-secondary hover:text-ink-primary',
              )}
            >
              {st === 'ALL' ? 'جميع الحالات' : ORDER_STATUS_LABELS_AR[st]}
            </button>
          ))}
        </div>
      </section>

      {feedback ? (
        <p
          className={cn(
            'rounded-xl border p-3 text-xs',
            feedback.ok
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-900',
          )}
        >
          {feedback.msg}
        </p>
      ) : null}

      {/* Orders List */}
      <section className="rounded-[22px] border border-border-hairline bg-white overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <p className="text-sm font-medium text-ink-primary">لا توجد طلبات مطابقة حالياً</p>
            <p className="text-xs text-ink-muted">
              تظهر هنا جميع طلبات العملاء الحية مع شارات التمييز بين الدفع عند الاستلام والدفع
              الإلكتروني.
            </p>
            <div className="flex justify-center gap-2 pt-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-3 py-1 text-[11px] font-semibold text-amber-900">
                <Banknote className="h-3.5 w-3.5" />
                دفع عند الاستلام (COD)
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-bg-commerce border border-border-hairline px-3 py-1 text-[11px] font-semibold text-ink-primary">
                <CreditCard className="h-3.5 w-3.5" />
                دفع إلكتروني (InstaPay / محفظة)
              </span>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-border-hairline">
            {filtered.map((ord) => (
              <div
                key={ord.orderId}
                className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 hover:bg-bg-commerce/40 text-xs"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-ink-primary" dir="ltr">
                      {ord.orderNumber}
                    </span>
                    <span
                      className={
                        ord.paymentType === 'COD'
                          ? 'inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900'
                          : 'inline-flex items-center gap-1 rounded-full bg-bg-commerce border border-border-hairline px-2.5 py-0.5 text-[11px] font-semibold text-ink-primary'
                      }
                    >
                      {ord.paymentType === 'COD'
                        ? 'دفع عند الاستلام (COD)'
                        : `دفع إلكتروني (${ord.paymentMethod})`}
                    </span>
                    <span className="rounded-full bg-apex-obsidian/10 px-2.5 py-0.5 text-[11px] font-semibold text-ink-primary">
                      {ORDER_STATUS_LABELS_AR[ord.orderStatus]}
                    </span>
                  </div>
                  <p className="text-ink-secondary">
                    {ord.customerSnapshot.name} ({ord.customerSnapshot.email}) ·{' '}
                    {ord.shippingAddress.governorate} · {ord.shippingAddress.city} · شحن{' '}
                    {formatEgp(ord.pricing.shippingFeeEgp)}
                  </p>
                  <p className="text-[11px] text-ink-muted">
                    {new Date(ord.createdAt).toLocaleString('ar-EG')}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-bold text-ink-primary">
                    {formatEgp(ord.pricing.totalEgp)}
                  </span>
                  {ord.shippingAddress.phone ? (
                    <a
                      href={buildWhatsAppLink(ord.shippingAddress.phone, ord.orderNumber)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-[11px] font-medium text-emerald-900"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      واتساب
                    </a>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => openOrderDetail(ord)}
                    className="inline-flex items-center gap-1 rounded-full bg-apex-obsidian px-4 py-1.5 text-[11px] font-semibold text-bg-commerce cursor-pointer"
                  >
                    <Eye className="h-3.5 w-3.5 text-apex-gold" />
                    مراجعة وإدارة
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleDeleteOrder(ord)}
                    aria-label={`حذف الطلب ${ord.orderNumber}`}
                    className="inline-flex items-center gap-1 rounded-full border border-red-200 px-3 py-1.5 text-[11px] font-medium text-red-700 hover:bg-red-50 cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    حذف
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Order Review Modal */}
      {selectedOrder ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 overflow-y-auto"
          onClick={() => setSelectedOrder(null)}
        >
          <div
            className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-[24px] border border-border-hairline bg-white p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-border-hairline pb-4">
              <div>
                <h3 className="text-lg font-bold text-ink-primary" dir="ltr">
                  {selectedOrder.orderNumber}
                </h3>
                <p className="text-xs text-ink-secondary">
                  {selectedOrder.customerSnapshot.name} ·{' '}
                  {selectedOrder.paymentType === 'COD'
                    ? 'دفع عند الاستلام (تأكيد واتساب)'
                    : `دفع إلكتروني (${selectedOrder.paymentMethod})`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                aria-label="إغلاق"
                className="rounded-full bg-bg-commerce p-2 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Items & Shipping */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="rounded-2xl bg-bg-commerce p-4 space-y-2">
                <p className="font-semibold text-ink-primary">المنتجات والفاتورة</p>
                {selectedOrder.items.map((it) => (
                  <div key={it.refId} className="flex justify-between">
                    <span>
                      {it.titleAr} × {it.quantity}
                    </span>
                    <strong>{formatEgp(it.lineTotalEgp)}</strong>
                  </div>
                ))}
                <div className="border-t border-border-hairline pt-2 space-y-1">
                  <div className="flex justify-between">
                    <span>الشحن ({selectedOrder.shippingAddress.shippingZone ?? 'OTHER'})</span>
                    <span>{formatEgp(selectedOrder.pricing.shippingFeeEgp)}</span>
                  </div>
                  {selectedOrder.pricing.couponDiscountEgp > 0 ? (
                    <div className="flex justify-between text-emerald-700">
                      <span>خصم ({selectedOrder.pricing.couponCode})</span>
                      <span>-{formatEgp(selectedOrder.pricing.couponDiscountEgp)}</span>
                    </div>
                  ) : null}
                  <div className="flex justify-between text-sm font-bold">
                    <span>الإجمالي</span>
                    <span>{formatEgp(selectedOrder.pricing.totalEgp)}</span>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl bg-bg-commerce p-4 space-y-1.5">
                <p className="font-semibold text-ink-primary">بيانات الشحن والتواصل</p>
                <p>{selectedOrder.shippingAddress.recipientName}</p>
                <p dir="ltr">{selectedOrder.shippingAddress.phone}</p>
                <p>
                  {selectedOrder.shippingAddress.governorate} — {selectedOrder.shippingAddress.city}
                </p>
                <p>{selectedOrder.shippingAddress.streetAddress}</p>
                {selectedOrder.senderPhone ? (
                  <p className="text-ink-muted" dir="ltr">
                    Sender: {selectedOrder.senderPhone} → {selectedOrder.targetAccountNumber}
                  </p>
                ) : null}
              </div>
            </div>

            {/* Secure Private Proof Viewer */}
            {selectedOrder.paymentType === 'ELECTRONIC' ? (
              <div className="rounded-2xl border border-border-hairline p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-ink-primary">
                    إثبات الدفع المحفوظ سرياً في Google Drive
                  </span>
                  <button
                    type="button"
                    disabled={proofLoading}
                    onClick={() => void handleLoadProof(selectedOrder)}
                    className="rounded-full bg-apex-obsidian px-4 py-1.5 text-white cursor-pointer disabled:opacity-50"
                  >
                    {proofLoading ? 'جاري الجلب الآمن...' : 'عرض صورة الإيصال'}
                  </button>
                </div>
                {proofError ? <p className="text-red-600">{proofError}</p> : null}
                {proofUrl ? (
                  <img
                    src={proofUrl}
                    alt="صورة إثبات الدفع"
                    className="max-h-72 rounded-xl border border-border-hairline object-contain mx-auto"
                  />
                ) : null}
              </div>
            ) : null}

            {/* Admin Actions */}
            {selectedOrder.orderStatus === 'PENDING' ? (
              <div className="rounded-2xl border border-apex-bronze/30 bg-bg-commerce/60 p-4 space-y-3 text-xs">
                <p className="font-semibold text-ink-primary">قرار الإدارة (تأكيد أو رفض)</p>
                <input
                  type="text"
                  value={internalNotes}
                  onChange={(e) => setInternalNotes(e.target.value)}
                  placeholder="ملاحظة داخلية اختيارية (مثال: تم تأكيد التحويل أو مكالمة واتساب)..."
                  className="w-full rounded-xl border border-border-hairline bg-white px-3 py-2"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() =>
                      void runAction(
                        async () =>
                          (await adminApi.confirmOrder(selectedOrder.orderId, internalNotes)).order,
                        'تم تأكيد الطلب بنجاح وتحويله إلى CONFIRMED.',
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-5 py-2 font-semibold text-white cursor-pointer"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    تأكيد الطلب (CONFIRMED)
                  </button>
                </div>
                <div className="flex flex-wrap gap-2 pt-2 border-t border-border-hairline">
                  <input
                    type="text"
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder="اكتب سبب الرفض الإلزامي لإرساله للعميل..."
                    className="flex-1 min-w-[200px] rounded-xl border border-border-hairline bg-white px-3 py-2"
                  />
                  <button
                    type="button"
                    disabled={busyAction || rejectReason.trim().length < 3}
                    onClick={() =>
                      void runAction(
                        async () =>
                          (
                            await adminApi.rejectOrder(
                              selectedOrder.orderId,
                              rejectReason.trim(),
                              internalNotes,
                            )
                          ).order,
                        'تم رفض الطلب وإرجاع المخزون المحجوز.',
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-full bg-red-700 px-4 py-2 font-semibold text-white disabled:opacity-45 cursor-pointer"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    رفض واسترجاع المخزون
                  </button>
                </div>
              </div>
            ) : null}

            {/* Shipping Progression */}
            {['CONFIRMED', 'PROCESSING', 'SHIPPED'].includes(selectedOrder.orderStatus) ? (
              <div className="rounded-2xl border border-border-hairline p-4 space-y-3 text-xs">
                <p className="font-semibold text-ink-primary flex items-center gap-1.5">
                  <Truck className="h-4 w-4 text-apex-gold-deep" />
                  تحديث حالة التجهيز والشحن
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={carrier}
                    onChange={(e) => setCarrier(e.target.value)}
                    placeholder="شركة الشحن (مثال: Bosta Express)"
                    className="rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
                  />
                  <input
                    type="text"
                    value={trackingNumber}
                    onChange={(e) => setTrackingNumber(e.target.value)}
                    placeholder="رقم التتبع / البوليصة"
                    dir="ltr"
                    className="rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
                  />
                  <input
                    type="text"
                    value={shippingNote}
                    onChange={(e) => setShippingNote(e.target.value)}
                    placeholder="ملاحظة للعميل في خط الطلب الزمني..."
                    className="sm:col-span-2 rounded-xl border border-border-hairline bg-bg-commerce px-3 py-2"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  {selectedOrder.orderStatus === 'CONFIRMED' ? (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() =>
                        void runAction(
                          async () =>
                            (
                              await adminApi.updateOrderStatus(selectedOrder.orderId, {
                                toStatus: 'PROCESSING',
                                note: shippingNote || 'جاري تجهيز وتغليف الطلب.',
                              })
                            ).order,
                          'تم التحديث إلى قيد التجهيز.',
                        )
                      }
                      className="rounded-full bg-blue-700 px-4 py-2 font-semibold text-white cursor-pointer"
                    >
                      تحويل لقيد التجهيز (PROCESSING)
                    </button>
                  ) : null}
                  {selectedOrder.orderStatus === 'CONFIRMED' ||
                  selectedOrder.orderStatus === 'PROCESSING' ? (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() =>
                        void runAction(
                          async () =>
                            (
                              await adminApi.updateOrderStatus(selectedOrder.orderId, {
                                toStatus: 'SHIPPED',
                                carrier,
                                trackingNumber,
                                note: shippingNote || 'تم تسليم الشحنة لشركة الشحن.',
                              })
                            ).order,
                          'تم الشحن وحفظ رقم التتبع.',
                        )
                      }
                      className="rounded-full bg-indigo-700 px-4 py-2 font-semibold text-white cursor-pointer"
                    >
                      تحويل إلى تم الشحن (SHIPPED)
                    </button>
                  ) : null}
                  {selectedOrder.orderStatus === 'SHIPPED' ? (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() =>
                        void runAction(
                          async () =>
                            (
                              await adminApi.updateOrderStatus(selectedOrder.orderId, {
                                toStatus: 'DELIVERED',
                                note: shippingNote || 'تم تسليم الطلب بنجاح.',
                              })
                            ).order,
                          'تم التسليم وتحصيل قيمة الطلب بنجاح.',
                        )
                      }
                      className="rounded-full bg-emerald-800 px-4 py-2 font-semibold text-white cursor-pointer"
                    >
                      تأكيد التسليم النهائي (DELIVERED)
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}

            <div className="flex items-center justify-between border-t border-border-hairline pt-4 text-xs">
              <span className="text-ink-muted">
                إزالة نهائية من سجل الطلبات (مع إرجاع أي مخزون محجوز):
              </span>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleDeleteOrder(selectedOrder)}
                className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-4 py-2 font-semibold text-red-700 hover:bg-red-100 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                حذف الطلب نهائياً
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
