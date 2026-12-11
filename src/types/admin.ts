export type OrderStatus =
  'PENDING' | 'CONFIRMED' | 'PROCESSING' | 'SHIPPED' | 'DELIVERED' | 'REJECTED' | 'CANCELLED';

export type PaymentType = 'ELECTRONIC' | 'COD';
export type PaymentMethod = 'WALLET' | 'INSTAPAY' | 'COD';
export type PaymentStatus =
  'PENDING_REVIEW' | 'VERIFIED' | 'REJECTED' | 'COD_PENDING' | 'COD_COLLECTED';
export type ShippingZone = 'BENI_SUEF_WEST' | 'BENI_SUEF_EAST' | 'OTHER';

export interface OrderItem {
  kind: 'PRODUCT' | 'BUNDLE';
  refId: string;
  titleAr: string;
  unitOriginalPriceEgp: number;
  unitFinalPriceEgp: number;
  quantity: number;
  lineTotalEgp: number;
}

export interface OrderStatusEvent {
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  actorId?: string;
  actorRole?: string;
  note: string | null;
  timestamp: string;
}

export interface AdminOrder {
  orderId: string;
  orderNumber: string;
  customerId: string;
  customerSnapshot: {
    name: string;
    email: string;
    phone: string;
  };
  items: OrderItem[];
  pricing: {
    subtotalEgp: number;
    offerSavingsEgp: number;
    couponCode: string | null;
    couponDiscountEgp: number;
    shippingFeeEgp: number;
    totalEgp: number;
  };
  paymentType: PaymentType;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  senderPhone: string;
  targetAccountNumber: string;
  paymentId: string;
  shippingAddress: {
    recipientName: string;
    phone: string;
    governorate: string;
    shippingZone?: ShippingZone;
    city: string;
    streetAddress: string;
    landmark?: string;
  };
  trackingInfo: {
    carrier: string | null;
    trackingNumber: string | null;
    estimatedDeliveryDays: string | null;
  };
  statusTimeline: OrderStatusEvent[];
  rejectionReason: string | null;
  createdAt: string;
  confirmedAt: string | null;
  confirmedBy: string | null;
  updatedAt: string;
}

export interface ProductImage {
  fileId: string;
  url: string;
  altAr: string;
  isPrimary: boolean;
  sortOrder: number;
}

export interface AdminProduct {
  productId: string;
  nameAr: string;
  nameEn: string;
  titleBoldPart: string;
  titleLightPart: string;
  slug: string;
  shortDescriptionAr: string;
  descriptionAr: string;
  benefitsAr: string[];
  instructionsAr: string[];
  specs: Array<{ keyLabel: string; valueText: string }>;
  images: ProductImage[];
  originalPriceEgp: number;
  discountPriceEgp: number | null;
  priceEgp: number;
  discountPercentage: number;
  activeOfferId: string | null;
  sku: string;
  unitLabelAr: string;
  stockQuantity: number;
  reservedQuantity: number;
  lowStockThreshold: number;
  categoryId: string;
  isActive: boolean;
  isFeatured: boolean;
  soldCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminCategory {
  categoryId: string;
  nameAr: string;
  nameEn: string;
  slug: string;
  descriptionAr: string;
  accentHex: string;
  sortOrder: number;
  isActive: boolean;
}

export interface AdminOffer {
  offerId: string;
  titleAr: string;
  titleBoldPart?: string;
  titleLightPart?: string;
  slug: string;
  descriptionAr: string;
  offerType: 'BUNDLE' | 'PRODUCT_DISCOUNT';
  bundleItems: Array<{ productId: string; quantity: number }>;
  originalPriceEgp: number;
  discountedPriceEgp: number;
  discountPercentage: number;
  savingsEgp?: number;
  imageUrl?: string;
  bannerFileId?: string;
  unitLabelAr?: string;
  startDate?: string | null;
  endDate?: string | null;
  isActive: boolean;
}

export interface AdminCoupon {
  couponId: string;
  code: string;
  discountType: 'PERCENTAGE' | 'FIXED_EGP';
  discountValue: number;
  maximumDiscountEgp: number | null;
  minimumOrderEgp: number;
  usageLimit: number | null;
  usedCount: number;
  restrictedProductIds: string[];
  startDate?: string | null;
  endDate?: string | null;
  isActive: boolean;
}

export interface AdminCustomerRecord {
  uid: string;
  name: string;
  email: string;
  phone: string | null;
  role: 'CUSTOMER' | 'ADMIN';
  isActive: boolean;
  stats: {
    orderCount: number;
    totalConfirmedSpentEgp: number;
  };
  createdAt: string;
}

export interface InventoryLogRecord {
  logId: string;
  productId: string;
  orderId: string | null;
  changeDelta: number;
  previousStock: number;
  newStock: number;
  reason: 'ORDER_RESERVE' | 'ORDER_REJECT_RELEASE' | 'ORDER_CANCEL_RELEASE' | 'ADMIN_ADJUST';
  actorId: string;
  note: string | null;
  timestamp: string;
}

export interface ActivityLogRecord {
  logId: string;
  adminId: string;
  adminEmail: string;
  action: string;
  entityType: string;
  entityId: string;
  previousValue: unknown;
  newValue: unknown;
  timestamp: string;
}

export interface AnalyticsDailyRecord {
  date: string;
  ordersSubmittedCount: number;
  ordersConfirmedCount: number;
  ordersRejectedCount: number;
  ordersDeliveredCount: number;
  grossSubmittedValueEgp: number;
  confirmedRevenueEgp: number;
  paymentMethodCounts: Record<string, number>;
  productUnitsConfirmed: Record<string, number>;
}

export interface PaymentAccountConfig {
  id: string;
  number: string;
  recipientName: string;
  supportsWallet: boolean;
  supportsInstaPay: boolean;
  instructionsAr: string;
  isActive: boolean;
}

export interface AdminPublicSettings {
  storeName: string;
  taglineAr: string;
  aboutShortAr: string;
  aboutFullAr: string;
  contactEmail: string;
  contactPhone: string | null;
  whatsappNumber: string | null;
  shippingFeeEgp: number;
  shippingZones: {
    beniSuefWestEgp: number;
    beniSuefEastEgp: number;
    otherGovernoratesEgp: number;
  };
  codEnabled: boolean;
  estimatedDeliveryAr: string;
  returnPolicySummaryAr: string;
  currency: 'EGP';
  paymentAccounts: PaymentAccountConfig[];
  socialLinks: Record<string, string | undefined>;
}

export interface AdminPrivateSettings {
  driveFolders: {
    productsFolderId: string;
    bannersFolderId: string;
    paymentProofsFolderId: string;
  };
  lowStockDefaultThreshold: number;
  emailNotificationsEnabled: boolean;
}
