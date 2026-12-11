import { z } from 'zod';
import { EGYPT_GOVERNORATES } from '@/utils/egypt';

export const cartLineSchema = z.object({
  kind: z.enum(['PRODUCT', 'BUNDLE']),
  refId: z.string().trim().min(1).max(120),
  quantity: z.number().int().min(1).max(50),
});

export const shippingZoneEnum = z.enum(['BENI_SUEF_WEST', 'BENI_SUEF_EAST', 'OTHER']);

export const quoteRequestSchema = z.object({
  lines: z.array(cartLineSchema).min(1).max(30),
  couponCode: z.string().trim().max(40).optional().nullable(),
  governorate: z.enum(EGYPT_GOVERNORATES as [string, ...string[]]).optional(),
  shippingZone: shippingZoneEnum.optional(),
});

export const couponValidateSchema = z.object({
  code: z.string().trim().min(2).max(40),
  lines: z.array(cartLineSchema).min(1).max(30),
});

export const shippingAddressSchema = z.object({
  recipientName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(10).max(20),
  governorate: z.enum(EGYPT_GOVERNORATES as [string, ...string[]]),
  shippingZone: shippingZoneEnum.optional(),
  city: z.string().trim().min(2).max(100),
  streetAddress: z.string().trim().min(4).max(300),
  landmark: z.string().trim().max(200).optional(),
});

export const orderMetadataSchema = z.object({
  lines: z.array(cartLineSchema).min(1).max(30),
  couponCode: z.string().trim().max(40).optional().nullable(),
  paymentMethod: z.enum(['WALLET', 'INSTAPAY', 'COD']),
  targetAccountNumber: z.string().trim().max(20).optional().default(''),
  senderPhone: z.string().trim().max(20).optional().default(''),
  shippingAddress: shippingAddressSchema,
});

export const orderJsonRequestSchema = orderMetadataSchema.extend({
  proofBase64: z.string().optional(),
  proofFileName: z.string().trim().max(120).optional(),
});

export const newsletterSchema = z.object({
  email: z.string().trim().email().max(254),
});

export const confirmOrderSchema = z.object({
  internalNotes: z.string().trim().max(500).optional(),
});

export const rejectOrderSchema = z.object({
  rejectionReason: z.string().trim().min(3).max(500),
  internalNotes: z.string().trim().max(500).optional(),
});

export const updateOrderStatusSchema = z.object({
  toStatus: z.enum(['PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED']),
  note: z.string().trim().max(500).optional(),
  carrier: z.string().trim().max(100).optional(),
  trackingNumber: z.string().trim().max(100).optional(),
});

export const productSchema = z.object({
  productId: z.string().trim().min(2).max(120).optional(),
  nameAr: z.string().trim().min(2).max(160),
  nameEn: z.string().trim().min(2).max(160),
  titleBoldPart: z.string().trim().max(120).optional(),
  titleLightPart: z.string().trim().max(120).optional(),
  slug: z.string().trim().min(2).max(140),
  shortDescriptionAr: z.string().trim().min(4).max(400),
  descriptionAr: z.string().trim().min(4).max(4000),
  benefitsAr: z.array(z.string().trim().min(1).max(300)).max(20).default([]),
  instructionsAr: z.array(z.string().trim().min(1).max(300)).max(20).default([]),
  specs: z
    .array(
      z.object({
        keyLabel: z.string().trim().min(1).max(80),
        valueText: z.string().trim().min(1).max(240),
      }),
    )
    .max(15)
    .default([]),
  images: z
    .array(
      z.object({
        fileId: z.string().trim().min(1).max(200),
        url: z.string().trim().min(1).max(600),
        altAr: z.string().trim().max(240).default('صورة منتج APEX'),
        isPrimary: z.boolean().default(false),
        sortOrder: z.number().int().min(0).max(50).default(1),
      }),
    )
    .max(12)
    .default([]),
  originalPriceEgp: z.number().positive().max(1000000),
  discountPriceEgp: z.number().positive().max(1000000).nullable().optional(),
  sku: z.string().trim().min(2).max(60),
  unitLabelAr: z.string().trim().min(1).max(100),
  stockQuantity: z.number().int().min(0).max(1000000),
  lowStockThreshold: z.number().int().min(0).max(10000).default(5),
  categoryId: z.string().trim().min(1).max(120),
  isActive: z.boolean().default(true),
  isFeatured: z.boolean().default(false),
});

export const categorySchema = z.object({
  categoryId: z.string().trim().min(2).max(120).optional(),
  nameAr: z.string().trim().min(2).max(120),
  nameEn: z.string().trim().min(2).max(120),
  slug: z.string().trim().min(2).max(120),
  descriptionAr: z.string().trim().max(500).default(''),
  accentHex: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/)
    .default('#B8862D'),
  sortOrder: z.number().int().min(0).max(1000).default(1),
  isActive: z.boolean().default(true),
});

export const offerSchema = z.object({
  offerId: z.string().trim().min(2).max(120).optional(),
  titleAr: z.string().trim().min(2).max(180),
  titleBoldPart: z.string().trim().max(120).optional(),
  titleLightPart: z.string().trim().max(120).optional(),
  slug: z.string().trim().min(2).max(140),
  descriptionAr: z.string().trim().max(1500),
  offerType: z.enum(['BUNDLE', 'PRODUCT_DISCOUNT']).default('BUNDLE'),
  bundleItems: z
    .array(
      z.object({
        productId: z.string().trim().min(1).max(120),
        quantity: z.number().int().min(1).max(50),
      }),
    )
    .min(1),
  originalPriceEgp: z.number().positive().max(1000000),
  discountedPriceEgp: z.number().positive().max(1000000),
  imageUrl: z.string().trim().max(600).optional(),
  bannerFileId: z.string().trim().max(200).optional(),
  unitLabelAr: z.string().trim().max(120).optional(),
  startDate: z.string().trim().nullable().optional(),
  endDate: z.string().trim().nullable().optional(),
  isActive: z.boolean().default(true),
});

export const inventoryAdjustSchema = z.object({
  productId: z.string().trim().min(1).max(120),
  delta: z
    .number()
    .int()
    .min(-10000)
    .max(10000)
    .refine((v) => v !== 0, {
      message: 'التغير يجب أن يختلف عن الصفر',
    }),
  note: z.string().trim().min(2).max(400),
});

export const couponSchema = z.object({
  code: z.string().trim().min(2).max(40),
  discountType: z.enum(['PERCENTAGE', 'FIXED_EGP']),
  discountValue: z.number().positive().max(100000),
  maximumDiscountEgp: z.number().positive().max(100000).nullable().optional(),
  minimumOrderEgp: z.number().min(0).max(1000000).default(0),
  usageLimit: z.number().int().positive().max(1000000).nullable().optional(),
  restrictedProductIds: z.array(z.string().trim().min(1)).default([]),
  startDate: z.string().trim().nullable().optional(),
  endDate: z.string().trim().nullable().optional(),
  isActive: z.boolean().default(true),
});

export const publicSettingsSchema = z.object({
  storeName: z.string().trim().min(2).max(80),
  taglineAr: z.string().trim().max(240),
  aboutShortAr: z.string().trim().max(600),
  aboutFullAr: z.string().trim().max(3000),
  contactEmail: z.string().trim().email().max(254),
  contactPhone: z.string().trim().max(30).nullable(),
  whatsappNumber: z.string().trim().max(30).nullable(),
  shippingFeeEgp: z.number().min(0).max(5000),
  shippingZones: z
    .object({
      beniSuefWestEgp: z.number().min(0).max(5000),
      beniSuefEastEgp: z.number().min(0).max(5000),
      otherGovernoratesEgp: z.number().min(0).max(5000),
    })
    .optional(),
  codEnabled: z.boolean().optional(),
  estimatedDeliveryAr: z.string().trim().max(200),
  returnPolicySummaryAr: z.string().trim().max(1000),
  paymentAccounts: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(60),
        number: z.string().trim().min(10).max(20),
        recipientName: z.string().trim().min(2).max(100),
        supportsWallet: z.boolean(),
        supportsInstaPay: z.boolean(),
        instructionsAr: z.string().trim().max(500),
        isActive: z.boolean(),
      }),
    )
    .min(1),
  socialLinks: z.record(z.string().trim().max(300).optional()).default({}),
  logoFileId: z.string().trim().max(200).nullable().optional(),
  homepageHeroBannerFileId: z.string().trim().max(200).nullable().optional(),
});

export const privateSettingsSchema = z.object({
  driveFolders: z.object({
    productsFolderId: z.string().trim().min(1).max(200),
    bannersFolderId: z.string().trim().min(1).max(200),
    paymentProofsFolderId: z.string().trim().min(1).max(200),
  }),
  lowStockDefaultThreshold: z.number().int().min(1).max(500).default(5),
  emailNotificationsEnabled: z.boolean().default(true),
});
