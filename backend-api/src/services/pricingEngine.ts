import type {
  CouponDoc,
  OfferDoc,
  OrderItem,
  ProductDoc,
  PublicSettingsDoc,
  ShippingZone,
  StoredDoc,
} from '@/types';
import { resolveShippingFeeEgp } from '@/utils/egypt';
import { ApiError } from '@/utils/errors';

export interface RequestedCartLine {
  kind: 'PRODUCT' | 'BUNDLE';
  refId: string;
  quantity: number;
}

export interface PricedOrderBreakdown {
  items: OrderItem[];
  unitDeductionsByProductId: Map<string, number>;
  subtotalEgp: number;
  offerSavingsEgp: number;
  couponCode: string | null;
  couponDiscountEgp: number;
  shippingFeeEgp: number;
  totalEgp: number;
}

function isWithinWindow(
  nowMs: number,
  startDate?: string | null,
  endDate?: string | null,
): boolean {
  if (startDate) {
    const startMs = Date.parse(startDate);
    if (!Number.isNaN(startMs) && nowMs < startMs) return false;
  }
  if (endDate) {
    const endMs = Date.parse(endDate);
    if (!Number.isNaN(endMs) && nowMs > endMs) return false;
  }
  return true;
}

/**
 * Authoritative server-side EGP calculation for products, bundle offers, coupons, and shipping.
 * Never consumes prices or totals submitted by the client.
 */
export function calculateTrustedOrderPricing(input: {
  lines: RequestedCartLine[];
  productsById: Map<string, StoredDoc<ProductDoc>>;
  offersById: Map<string, StoredDoc<OfferDoc>>;
  couponDoc: StoredDoc<CouponDoc> | null;
  requestedCouponCode?: string | null;
  governorate?: string;
  shippingZone?: ShippingZone;
  settings: PublicSettingsDoc;
  nowMs?: number;
}): PricedOrderBreakdown {
  const {
    lines,
    productsById,
    offersById,
    couponDoc,
    requestedCouponCode,
    governorate,
    shippingZone,
    settings,
    nowMs = Date.now(),
  } = input;

  if (!Array.isArray(lines) || lines.length === 0) {
    throw new ApiError(400, 'EMPTY_CART', 'سلة المشتريات فارغة.');
  }

  const items: OrderItem[] = [];
  const unitDeductionsByProductId = new Map<string, number>();

  for (const line of lines) {
    if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 50) {
      throw new ApiError(400, 'INVALID_QUANTITY', 'الكمية المطلوبة غير صالحة.');
    }

    if (line.kind === 'PRODUCT') {
      const prodEntry = productsById.get(line.refId);
      if (!prodEntry || !prodEntry.data.isActive) {
        throw new ApiError(404, 'PRODUCT_NOT_AVAILABLE', 'أحد المنتجات المطلوبة غير متاح حالياً.');
      }
      const p = prodEntry.data;
      const unitOriginal = Math.max(0, Math.round(p.originalPriceEgp));
      const unitFinal = Math.max(
        0,
        Math.round(p.discountPriceEgp !== null ? p.discountPriceEgp : p.priceEgp),
      );
      const deductions = [{ productId: p.productId, units: line.quantity }];

      unitDeductionsByProductId.set(
        p.productId,
        (unitDeductionsByProductId.get(p.productId) ?? 0) + line.quantity,
      );

      items.push({
        kind: 'PRODUCT',
        refId: p.productId,
        titleAr: p.nameAr,
        unitOriginalPriceEgp: unitOriginal,
        unitFinalPriceEgp: unitFinal,
        quantity: line.quantity,
        lineTotalEgp: unitFinal * line.quantity,
        stockDeductions: deductions,
      });
    } else {
      const offerEntry = offersById.get(line.refId);
      if (!offerEntry || !offerEntry.data.isActive) {
        throw new ApiError(404, 'OFFER_NOT_AVAILABLE', 'العرض أو الباقة المطلوبة غير متاحة حالياً.');
      }
      const offer = offerEntry.data;
      if (!isWithinWindow(nowMs, offer.startDate, offer.endDate)) {
        throw new ApiError(400, 'OFFER_EXPIRED', 'انتهت صلاحية هذا العرض الترويجي.');
      }
      if (!offer.bundleItems || offer.bundleItems.length === 0) {
        throw new ApiError(400, 'INVALID_BUNDLE_CONFIG', 'إعدادات الباقة غير مكتملة.');
      }

      const deductions: Array<{ productId: string; units: number }> = [];
      for (const bi of offer.bundleItems) {
        const prodEntry = productsById.get(bi.productId);
        if (!prodEntry || !prodEntry.data.isActive) {
          throw new ApiError(
            409,
            'BUNDLE_PRODUCT_UNAVAILABLE',
            'أحد منتجات الباقة غير متاح حالياً.',
          );
        }
        const totalUnits = bi.quantity * line.quantity;
        deductions.push({ productId: bi.productId, units: totalUnits });
        unitDeductionsByProductId.set(
          bi.productId,
          (unitDeductionsByProductId.get(bi.productId) ?? 0) + totalUnits,
        );
      }

      const unitOriginal = Math.max(0, Math.round(offer.originalPriceEgp));
      const unitFinal = Math.max(0, Math.round(offer.discountedPriceEgp));
      items.push({
        kind: 'BUNDLE',
        refId: offer.offerId,
        titleAr: offer.titleAr,
        unitOriginalPriceEgp: unitOriginal,
        unitFinalPriceEgp: unitFinal,
        quantity: line.quantity,
        lineTotalEgp: unitFinal * line.quantity,
        stockDeductions: deductions,
      });
    }
  }

  // Enforce total physical stock across single items and bundles combined
  for (const [productId, requiredUnits] of unitDeductionsByProductId.entries()) {
    const prodEntry = productsById.get(productId);
    const available = prodEntry?.data.stockQuantity ?? 0;
    if (!prodEntry || available < requiredUnits) {
      throw new ApiError(
        409,
        'OUT_OF_STOCK',
        `الكمية المطلوبة غير متوفرة في المخزون للمنتج (${prodEntry?.data.nameAr ?? productId}). المتاح حالياً: ${available}.`,
      );
    }
  }

  const subtotalEgp = items.reduce((sum, item) => sum + item.lineTotalEgp, 0);
  const offerSavingsEgp = items.reduce(
    (sum, item) =>
      sum + Math.max(0, item.unitOriginalPriceEgp - item.unitFinalPriceEgp) * item.quantity,
    0,
  );

  let appliedCouponCode: string | null = null;
  let couponDiscountEgp = 0;

  const trimmedCoupon = requestedCouponCode?.trim().toUpperCase();
  if (trimmedCoupon) {
    if (!couponDoc || !couponDoc.data.isActive) {
      throw new ApiError(400, 'INVALID_COUPON', 'كود الخصم غير صالح أو غير مفعل.');
    }
    const c = couponDoc.data;
    if (!isWithinWindow(nowMs, c.startDate, c.endDate)) {
      throw new ApiError(400, 'COUPON_EXPIRED', 'انتهت صلاحية كود الخصم أو لم يبدأ بعد.');
    }
    if (c.usageLimit !== null && c.usedCount >= c.usageLimit) {
      throw new ApiError(
        400,
        'COUPON_USAGE_EXHAUSTED',
        'تم استهلاك الحد الأقصى لاستخدام هذا الكوبون.',
      );
    }
    if (subtotalEgp < c.minimumOrderEgp) {
      throw new ApiError(
        400,
        'COUPON_MINIMUM_NOT_MET',
        `الحد الأدنى لاستخدام الكوبون هو ${c.minimumOrderEgp} ج.م.`,
      );
    }

    let eligibleSubtotal = subtotalEgp;
    if (c.restrictedProductIds.length > 0) {
      eligibleSubtotal = items.reduce((sum, it) => {
        const applies = it.stockDeductions.some((sd) =>
          c.restrictedProductIds.includes(sd.productId),
        );
        return applies ? sum + it.lineTotalEgp : sum;
      }, 0);

      if (eligibleSubtotal <= 0) {
        throw new ApiError(
          400,
          'COUPON_NOT_APPLICABLE',
          'هذا الكوبون مخصص لمنتجات غير موجودة في سلتك الحالية.',
        );
      }
    }

    if (c.discountType === 'PERCENTAGE') {
      const rawDiscount = Math.round((eligibleSubtotal * c.discountValue) / 100);
      couponDiscountEgp =
        c.maximumDiscountEgp !== null ? Math.min(rawDiscount, c.maximumDiscountEgp) : rawDiscount;
    } else {
      couponDiscountEgp = Math.min(eligibleSubtotal, Math.round(c.discountValue));
    }

    appliedCouponCode = c.code;
  }

  const shippingFeeEgp = resolveShippingFeeEgp(governorate, shippingZone, settings);
  const totalEgp = Math.max(0, subtotalEgp - couponDiscountEgp + shippingFeeEgp);

  return {
    items,
    unitDeductionsByProductId,
    subtotalEgp,
    offerSavingsEgp,
    couponCode: appliedCouponCode,
    couponDiscountEgp,
    shippingFeeEgp,
    totalEgp,
  };
}
