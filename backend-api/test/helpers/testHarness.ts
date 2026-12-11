import { createWorkerApp } from '@/app';
import type { JwkKeyMap } from '@/security/firebaseTokenVerifier';
import { SlidingWindowRateLimiter } from '@/security/rateLimiter';
import type {
  AdminPrivateSettingsDoc,
  AtomicWriteOp,
  CouponDoc,
  DriveFileResult,
  DriveStorageProvider,
  DriveUploadResult,
  Env,
  FirestoreStore,
  OfferDoc,
  ProductDoc,
  PublicSettingsDoc,
  StoredDoc,
  UserDoc,
} from '@/types';
import { ConcurrencyConflictError } from '@/utils/errors';

export const TEST_PROJECT_ID = 'apex-610b7';
export const VALID_JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
export const VALID_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00,
]);

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export class InMemoryFirestoreStore implements FirestoreStore {
  private collections = new Map<string, Map<string, { data: unknown; version: number }>>();

  private getCol(name: string) {
    let col = this.collections.get(name);
    if (!col) {
      col = new Map();
      this.collections.set(name, col);
    }
    return col;
  }

  seed(collection: string, id: string, data: unknown) {
    this.getCol(collection).set(id, { data: structuredClone(data), version: 1 });
  }

  async getDoc<T>(collection: string, id: string): Promise<StoredDoc<T> | null> {
    const entry = this.getCol(collection).get(id);
    if (!entry) return null;
    return {
      id,
      data: structuredClone(entry.data) as T,
      updateTime: `v${entry.version}`,
    };
  }

  async listDocs<T>(collection: string): Promise<Array<StoredDoc<T>>> {
    const out: Array<StoredDoc<T>> = [];
    for (const [id, entry] of this.getCol(collection).entries()) {
      out.push({
        id,
        data: structuredClone(entry.data) as T,
        updateTime: `v${entry.version}`,
      });
    }
    return out;
  }

  async commit(writes: AtomicWriteOp[]): Promise<void> {
    // Check all preconditions first to keep commit semantics atomic
    for (const op of writes) {
      const existing = this.getCol(op.collection).get(op.id);
      if (op.precondition?.exists === false && existing) {
        throw new ConcurrencyConflictError();
      }
      if (op.precondition?.exists === true && !existing) {
        throw new ConcurrencyConflictError();
      }
      if (op.precondition?.updateTime !== undefined) {
        const expected = `v${existing?.version ?? -1}`;
        if (!existing || expected !== op.precondition.updateTime) {
          throw new ConcurrencyConflictError();
        }
      }
    }

    for (const op of writes) {
      const col = this.getCol(op.collection);
      if (op.type === 'delete') {
        col.delete(op.id);
      } else {
        const prev = col.get(op.id);
        col.set(op.id, { data: structuredClone(op.data), version: (prev?.version ?? 0) + 1 });
      }
    }
  }
}

export class InMemoryDriveProvider implements DriveStorageProvider {
  readonly files = new Map<
    string,
    { folderId: string; mimeType: string; bytes: Uint8Array; isPrivate: boolean }
  >();

  async uploadPaymentProof(input: {
    orderId: string;
    orderNumber: string;
    folderId: string;
    fileName: string;
    mimeType: string;
    bytes: Uint8Array;
  }): Promise<DriveUploadResult> {
    const fileId = `drv-proof-${this.files.size + 1}-${Date.now()}`;
    this.files.set(fileId, {
      folderId: input.folderId,
      mimeType: input.mimeType,
      bytes: input.bytes,
      isPrivate: true,
    });
    return {
      fileId,
      folderId: input.folderId,
      mimeType: input.mimeType,
      sizeBytes: input.bytes.byteLength,
    };
  }

  async uploadCatalogMedia(input: {
    targetFolder: 'PRODUCTS' | 'BANNERS';
    folderId: string;
    fileName: string;
    mimeType: string;
    bytes: Uint8Array;
  }): Promise<DriveUploadResult> {
    const fileId = `drv-pub-${this.files.size + 1}-${Date.now()}`;
    this.files.set(fileId, {
      folderId: input.folderId,
      mimeType: input.mimeType,
      bytes: input.bytes,
      isPrivate: false,
    });
    return {
      fileId,
      folderId: input.folderId,
      mimeType: input.mimeType,
      sizeBytes: input.bytes.byteLength,
    };
  }

  async fetchPrivateFile(fileId: string): Promise<DriveFileResult> {
    const entry = this.files.get(fileId);
    if (!entry) throw new Error(`Missing drive proof file: ${fileId}`);
    return { bytes: entry.bytes, mimeType: entry.mimeType };
  }

  async fetchPublicMedia(fileId: string): Promise<DriveFileResult> {
    const entry = this.files.get(fileId);
    if (!entry || entry.isPrivate) throw new Error(`Missing public drive file: ${fileId}`);
    return { bytes: entry.bytes, mimeType: entry.mimeType };
  }
}

export async function createWorkerTestHarness(options?: {
  rateMax?: number;
  rateWindowSec?: number;
}) {
  const keyPair = (await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;

  const publicJwk = (await crypto.subtle.exportKey('jwk', keyPair.publicKey)) as JsonWebKey;
  const kid = 'test-key-1';
  const jwks: JwkKeyMap = { [kid]: Object.assign({}, publicJwk, { kid }) };

  async function signToken(overrides?: {
    sub?: string;
    email?: string;
    email_verified?: boolean;
    iss?: string;
    aud?: string;
    exp?: number;
    iat?: number;
    name?: string;
  }): Promise<string> {
    const nowSec = Math.floor(Date.now() / 1000);
    const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }));
    const payload = base64UrlEncode(
      JSON.stringify({
        iss: overrides?.iss ?? `https://securetoken.google.com/${TEST_PROJECT_ID}`,
        aud: overrides?.aud ?? TEST_PROJECT_ID,
        sub: overrides?.sub ?? 'cust-uid-1',
        email: overrides?.email ?? 'customer@example.com',
        email_verified: overrides?.email_verified ?? true,
        name: overrides?.name ?? 'عميل اختبار',
        iat: overrides?.iat ?? nowSec - 10,
        exp: overrides?.exp ?? nowSec + 3600,
      }),
    );
    const sig = await crypto.subtle.sign(
      'RSASSA-PKCS1-v1_5',
      keyPair.privateKey,
      new TextEncoder().encode(`${header}.${payload}`),
    );
    return `${header}.${payload}.${base64UrlEncode(new Uint8Array(sig))}`;
  }

  const store = new InMemoryFirestoreStore();
  const drive = new InMemoryDriveProvider();
  const rateLimiter = new SlidingWindowRateLimiter();

  const nowIso = new Date().toISOString();
  const customerUser: UserDoc = {
    uid: 'cust-uid-1',
    name: 'عميل اختبار',
    email: 'customer@example.com',
    phone: '01012345678',
    role: 'CUSTOMER',
    isActive: true,
    savedAddresses: [],
    stats: { orderCount: 0, totalConfirmedSpentEgp: 0 },
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const adminUser: UserDoc = {
    uid: 'admin-uid-1',
    name: 'إدارة متجر APEX',
    email: 'apex.shop.egypt@gmail.com',
    phone: null,
    role: 'ADMIN',
    isActive: true,
    savedAddresses: [],
    stats: { orderCount: 0, totalConfirmedSpentEgp: 0 },
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  store.seed('users', customerUser.uid, customerUser);
  store.seed('users', adminUser.uid, adminUser);

  const creatine: ProductDoc = {
    productId: 'prod-creatine-oneshot',
    nameAr: 'APEX Creatine One Shot',
    nameEn: 'APEX Creatine One Shot',
    titleBoldPart: 'APEX Creatine',
    titleLightPart: 'One Shot.',
    slug: 'apex-creatine-one-shot',
    shortDescriptionAr: 'كرياتين نقي 15 شوت',
    descriptionAr: 'وصف كامل',
    benefitsAr: [],
    instructionsAr: [],
    specs: [],
    images: [],
    originalPriceEgp: 400,
    discountPriceEgp: null,
    priceEgp: 400,
    discountPercentage: 0,
    activeOfferId: 'offer-creatine-bundle',
    sku: 'APX-CR-15',
    unitLabelAr: 'علبة 15 شوت',
    stockQuantity: 25,
    reservedQuantity: 0,
    lowStockThreshold: 5,
    categoryId: 'cat-performance',
    isActive: true,
    isFeatured: true,
    soldCount: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const nadure: ProductDoc = {
    productId: 'prod-nadure-drops',
    nameAr: 'Nadure Drops (ناديور دروبس)',
    nameEn: 'Nadure Drops',
    titleBoldPart: 'Nadure Drops',
    titleLightPart: 'تحلية نقية.',
    slug: 'nadure-liquid-drops',
    shortDescriptionAr: 'قطرات تحلية',
    descriptionAr: 'وصف كامل',
    benefitsAr: [],
    instructionsAr: [],
    specs: [],
    images: [],
    originalPriceEgp: 250,
    discountPriceEgp: null,
    priceEgp: 250,
    discountPercentage: 0,
    activeOfferId: null,
    sku: 'NDR-DRP-15',
    unitLabelAr: 'عبوة 15 مل',
    stockQuantity: 40,
    reservedQuantity: 0,
    lowStockThreshold: 8,
    categoryId: 'cat-sweeteners',
    isActive: true,
    isFeatured: true,
    soldCount: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  store.seed('products', creatine.productId, creatine);
  store.seed('products', nadure.productId, nadure);

  const bundle: OfferDoc = {
    offerId: 'offer-creatine-bundle',
    titleAr: 'عرض التوفير: باكدج APEX Creatine',
    slug: 'apex-creatine-bundle',
    descriptionAr: 'علبتان كرياتين',
    offerType: 'BUNDLE',
    bundleItems: [{ productId: 'prod-creatine-oneshot', quantity: 2 }],
    productIds: ['prod-creatine-oneshot'],
    originalPriceEgp: 800,
    discountedPriceEgp: 600,
    discountPercentage: 25,
    savingsEgp: 200,
    isActive: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  store.seed('offers', bundle.offerId, bundle);

  const coupon: CouponDoc = {
    couponId: 'APEX10',
    code: 'APEX10',
    discountType: 'PERCENTAGE',
    discountValue: 10,
    maximumDiscountEgp: 150,
    minimumOrderEgp: 250,
    usageLimit: 100,
    usedCount: 0,
    restrictedProductIds: [],
    isActive: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  store.seed('coupons', coupon.code, coupon);

  const publicSettings: PublicSettingsDoc = {
    storeName: 'APEX',
    taglineAr: 'أداء أقوى',
    aboutShortAr: 'نبذة',
    aboutFullAr: 'نبذة كاملة',
    contactEmail: 'apex.shop.egypt@gmail.com',
    contactPhone: null,
    whatsappNumber: null,
    shippingFeeEgp: 80,
    shippingZones: {
      beniSuefWestEgp: 30,
      beniSuefEastEgp: 55,
      otherGovernoratesEgp: 80,
    },
    codEnabled: true,
    estimatedDeliveryAr: '2 إلى 3 أيام عمل',
    returnPolicySummaryAr: '14 يوم',
    currency: 'EGP',
    paymentAccounts: [
      {
        id: 'primary-wallet-instapay',
        number: '01023008628',
        recipientName: 'APEX Store',
        supportsWallet: true,
        supportsInstaPay: true,
        instructionsAr: 'تحويل برقم الهاتف',
        isActive: true,
      },
      {
        id: 'secondary-wallet-only',
        number: '01094833047',
        recipientName: 'APEX Store Wallet',
        supportsWallet: true,
        supportsInstaPay: false,
        instructionsAr: 'محفظة فقط',
        isActive: true,
      },
    ],
    socialLinks: {},
  };
  const privateSettings: AdminPrivateSettingsDoc = {
    driveFolders: {
      productsFolderId: 'PRODUCTS_DIR_1',
      bannersFolderId: 'BANNERS_DIR_1',
      paymentProofsFolderId: 'PROOFS_DIR_1',
    },
    lowStockDefaultThreshold: 5,
    emailNotificationsEnabled: true,
  };
  store.seed('settings', 'public_storefront', publicSettings);
  store.seed('settings', 'admin_private', privateSettings);

  const app = createWorkerApp({
    getStore: () => store,
    getDrive: () => drive,
    jwkLoader: async () => jwks,
    rateLimiter,
  });

  const env: Env = {
    FIREBASE_PROJECT_ID: TEST_PROJECT_ID,
    ALLOWED_ORIGINS: 'http://localhost:5173,http://localhost:5174',
    RATE_LIMIT_MAX_REQUESTS: String(options?.rateMax ?? 100),
    RATE_LIMIT_WINDOW_SECONDS: String(options?.rateWindowSec ?? 60),
  };

  return { app, env, store, drive, signToken };
}
