export interface Env {
  FIREBASE_PROJECT_ID: string;
  FIREBASE_CLIENT_EMAIL?: string;
  FIREBASE_PRIVATE_KEY?: string;
  ALLOWED_ORIGINS?: string;
  RATE_LIMIT_MAX_REQUESTS?: string;
  RATE_LIMIT_WINDOW_SECONDS?: string;
  GAS_WEBAPP_URL?: string;
  GAS_SHARED_SECRET?: string;
}

export interface VerifiedAuthToken {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
}

export type OrderStatus =
  'PENDING' | 'CONFIRMED' | 'PROCESSING' | 'SHIPPED' | 'DELIVERED' | 'REJECTED' | 'CANCELLED';

export type PaymentType = 'ELECTRONIC' | 'COD';
export type PaymentMethod = 'WALLET' | 'INSTAPAY' | 'COD';
export type PaymentStatus =
  'PENDING_REVIEW' | 'VERIFIED' | 'REJECTED' | 'COD_PENDING' | 'COD_COLLECTED';
export type ShippingZone = 'BENI_SUEF_WEST' | 'BENI_SUEF_EAST' | 'OTHER';

export interface SavedAddress {
  id: string;
  label: string;
  recipientName: string;
  phone: string;
  governorate: string;
  shippingZone?: ShippingZone;
  city: string;
  streetAddress: string;
  landmark?: string;
  isDefault: boolean;
}

export interface UserDoc {
  uid: string;
  name: string;
  email: string;
  phone: string | null;
  role: 'CUSTOMER' | 'ADMIN';
  isActive: boolean;
  savedAddresses: SavedAddress[];
  stats: {
    orderCount: number;
    totalConfirmedSpentEgp: number;
  };
  createdAt: string;
  updatedAt: string;
}

export interface CategoryDoc {
  categoryId: string;
  nameAr: string;
  nameEn: string;
  slug: string;
  descriptionAr: string;
  accentHex: string;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProductImage {
  fileId: string;
  url: string;
  altAr: string;
  isPrimary: boolean;
  sortOrder: number;
}

export interface ProductDoc {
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
  themeAccent?: {
    primaryHex: string;
    secondaryHex: string;
    surfaceMode: 'dark' | 'light';
  };
  isActive: boolean;
  isFeatured: boolean;
  soldCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface OfferDoc {
  offerId: string;
  titleAr: string;
  titleBoldPart?: string;
  titleLightPart?: string;
  slug: string;
  descriptionAr: string;
  offerType: 'BUNDLE' | 'PRODUCT_DISCOUNT';
  bundleItems: Array<{ productId: string; quantity: number }>;
  productIds: string[];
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
  createdAt: string;
  updatedAt: string;
}

export interface CouponDoc {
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
  createdAt: string;
  updatedAt: string;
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

export interface PublicSettingsDoc {
  storeName: string;
  taglineAr: string;
  aboutShortAr: string;
  aboutFullAr: string;
  contactEmail: string;
  contactPhone: string | null;
  whatsappNumber: string | null;
  shippingFeeEgp: number;
  shippingZones?: {
    beniSuefWestEgp: number;
    beniSuefEastEgp: number;
    otherGovernoratesEgp: number;
  };
  codEnabled?: boolean;
  estimatedDeliveryAr: string;
  returnPolicySummaryAr: string;
  currency: 'EGP';
  paymentAccounts: PaymentAccountConfig[];
  socialLinks: Record<string, string | undefined>;
  logoFileId?: string | null;
  homepageHeroBannerFileId?: string | null;
  updatedAt?: string;
}

export interface AdminPrivateSettingsDoc {
  driveFolders: {
    productsFolderId: string;
    bannersFolderId: string;
    paymentProofsFolderId: string;
  };
  lowStockDefaultThreshold: number;
  emailNotificationsEnabled: boolean;
  updatedAt?: string;
}

export interface OrderItem {
  kind: 'PRODUCT' | 'BUNDLE';
  refId: string;
  titleAr: string;
  unitOriginalPriceEgp: number;
  unitFinalPriceEgp: number;
  quantity: number;
  lineTotalEgp: number;
  stockDeductions: Array<{ productId: string; units: number }>;
}

export interface OrderStatusEvent {
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  actorId: string;
  actorRole: 'CUSTOMER' | 'ADMIN' | 'SYSTEM';
  note: string | null;
  timestamp: string;
}

export interface OrderDoc {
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

export interface PaymentDoc {
  paymentId: string;
  orderId: string;
  orderNumber: string;
  customerId: string;
  method: PaymentMethod;
  amountEgp: number;
  targetAccountNumber: string;
  senderPhone: string;
  proofFileId: string;
  proofFolderId: string;
  proofMimeType: string;
  proofSizeBytes: number;
  status: PaymentStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
  internalNotes: string | null;
  createdAt: string;
}

export interface InventoryLogDoc {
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

export interface ActivityLogDoc {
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

export interface NotificationDoc {
  notificationId: string;
  customerId: string;
  orderId: string;
  orderNumber: string;
  type: 'ORDER_SUBMITTED' | 'PAYMENT_CONFIRMED' | 'PAYMENT_REJECTED' | 'ORDER_STATUS_UPDATED';
  titleAr: string;
  bodyAr: string;
  isRead: boolean;
  createdAt: string;
}

export interface AnalyticsDailyDoc {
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

export interface IdempotencyDoc {
  key: string;
  customerId: string;
  orderId: string;
  orderNumber: string;
  createdAt: string;
}

export interface CounterDoc {
  lastSeq: number;
  updatedAt: string;
}

export interface StoredDoc<T> {
  id: string;
  data: T;
  updateTime?: string;
}

export type AtomicWriteOp =
  | {
      type: 'set';
      collection: string;
      id: string;
      data: Record<string, unknown>;
      precondition?: { exists?: boolean; updateTime?: string };
    }
  | {
      type: 'delete';
      collection: string;
      id: string;
      precondition?: { exists?: boolean; updateTime?: string };
    };

export interface FirestoreStore {
  getDoc<T>(collection: string, id: string): Promise<StoredDoc<T> | null>;
  listDocs<T>(collection: string): Promise<Array<StoredDoc<T>>>;
  commit(writes: AtomicWriteOp[]): Promise<void>;
}

export interface DriveUploadResult {
  fileId: string;
  folderId: string;
  mimeType: string;
  sizeBytes: number;
}

export interface DriveFileResult {
  bytes: Uint8Array;
  mimeType: string;
}

export interface DriveStorageProvider {
  uploadPaymentProof(input: {
    orderId: string;
    orderNumber: string;
    folderId: string;
    fileName: string;
    mimeType: string;
    bytes: Uint8Array;
  }): Promise<DriveUploadResult>;
  uploadCatalogMedia(input: {
    targetFolder: 'PRODUCTS' | 'BANNERS';
    folderId: string;
    fileName: string;
    mimeType: string;
    bytes: Uint8Array;
  }): Promise<DriveUploadResult>;
  fetchPrivateFile(fileId: string): Promise<DriveFileResult>;
  fetchPublicMedia(fileId: string): Promise<DriveFileResult>;
  logOrderToSheet?(input: {
    orderNumber: string;
    createdAt: string;
    customerName: string;
    phone: string;
    governorate: string;
    shippingZoneLabel: string;
    shippingFeeEgp: number;
    paymentTypeLabel: string;
    paymentMethod: PaymentMethod;
    totalEgp: number;
    orderStatus: OrderStatus;
  }): Promise<void>;
}
