import type { PublicSettingsDoc, ShippingZone } from '@/types';
import { ApiError } from '@/utils/errors';

export const EGYPT_GOVERNORATES: readonly string[] = [
  'القاهرة',
  'الجيزة',
  'الإسكندرية',
  'الدقهلية',
  'الشرقية',
  'المنوفية',
  'القليوبية',
  'البحيرة',
  'الغربية',
  'بورسعيد',
  'السويس',
  'الإسماعيلية',
  'دمياط',
  'كفر الشيخ',
  'الفيوم',
  'بني سويف',
  'المنيا',
  'أسيوط',
  'سوهاج',
  'قنا',
  'الأقصر',
  'أسوان',
  'البحر الأحمر',
  'الوادي الجديد',
  'مطروح',
  'شمال سيناء',
  'جنوب سيناء',
];

export const DEFAULT_SHIPPING_ZONES = {
  beniSuefWestEgp: 30,
  beniSuefEastEgp: 55,
  otherGovernoratesEgp: 80,
} as const;

export function getShippingZoneLabelAr(governorate: string, zone?: ShippingZone): string {
  if (governorate.trim() === 'بني سويف') {
    if (zone === 'BENI_SUEF_WEST') return 'بني سويف غرب';
    if (zone === 'BENI_SUEF_EAST') return 'بني سويف شرق';
    return 'بني سويف';
  }
  return 'محافظات أخرى (شحن ثابت)';
}

/**
 * Computes authoritative shipping fee in EGP from governorate & Beni Suef East/West selection.
 */
export function resolveShippingFeeEgp(
  governorate: string | undefined,
  shippingZone: ShippingZone | undefined,
  settings: PublicSettingsDoc,
): number {
  const zones = settings.shippingZones ?? {
    beniSuefWestEgp: DEFAULT_SHIPPING_ZONES.beniSuefWestEgp,
    beniSuefEastEgp: DEFAULT_SHIPPING_ZONES.beniSuefEastEgp,
    otherGovernoratesEgp: settings.shippingFeeEgp ?? DEFAULT_SHIPPING_ZONES.otherGovernoratesEgp,
  };

  if (governorate && governorate.trim() === 'بني سويف') {
    if (shippingZone === 'BENI_SUEF_WEST') return Math.max(0, Math.round(zones.beniSuefWestEgp));
    if (shippingZone === 'BENI_SUEF_EAST') return Math.max(0, Math.round(zones.beniSuefEastEgp));
    throw new ApiError(
      400,
      'SHIPPING_ZONE_REQUIRED',
      'يرجى تحديد منطقة الشحن داخل بني سويف (بني سويف غرب 30 ج.م أو بني سويف شرق 55 ج.م).',
    );
  }

  return Math.max(0, Math.round(zones.otherGovernoratesEgp ?? settings.shippingFeeEgp ?? 80));
}

/** Normalizes Arabic-Indic digits and strips whitespace/hyphens from Egyptian phone numbers. */
export function normalizeEgyptianPhone(input: string): string {
  const arabicIndic = '٠١٢٣٤٥٦٧٨٩';
  const normalizedDigits = input
    .trim()
    .replace(/[٠-٩]/g, (ch) => String(arabicIndic.indexOf(ch)))
    .replace(/[\s\-()]+/g, '');

  if (normalizedDigits.startsWith('+20')) return `0${normalizedDigits.slice(3)}`;
  if (normalizedDigits.startsWith('20') && normalizedDigits.length === 12) {
    return `0${normalizedDigits.slice(2)}`;
  }
  return normalizedDigits;
}

/** Validates standard 11-digit Egyptian mobile numbers (010, 011, 012, 015). */
export function isValidEgyptianPhone(input: string): boolean {
  const normalized = normalizeEgyptianPhone(input);
  return /^01[0125]\d{8}$/.test(normalized);
}
