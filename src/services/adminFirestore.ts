import { collection, doc, getDoc, getDocs, onSnapshot, Timestamp } from 'firebase/firestore';
import { getAdminFirebaseClients } from '@/services/firebase/client';
import type {
  ActivityLogRecord,
  AdminCategory,
  AdminCoupon,
  AdminCustomerRecord,
  AdminOffer,
  AdminOrder,
  AdminPrivateSettings,
  AdminProduct,
  AdminPublicSettings,
  AnalyticsDailyRecord,
  InventoryLogRecord,
} from '@/types/admin';

function tsToIso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === 'string' && value.trim()) return value;
  return new Date(0).toISOString();
}

export interface AdminSnapshotData {
  orders: AdminOrder[];
  products: AdminProduct[];
  categories: AdminCategory[];
  offers: AdminOffer[];
  coupons: AdminCoupon[];
  customers: AdminCustomerRecord[];
  inventoryLogs: InventoryLogRecord[];
  activityLogs: ActivityLogRecord[];
  analyticsDaily: AnalyticsDailyRecord[];
  publicSettings: AdminPublicSettings;
  privateSettings: AdminPrivateSettings;
}

export const DEFAULT_ADMIN_PUBLIC_SETTINGS: AdminPublicSettings = {
  storeName: 'APEX',
  taglineAr: 'أداء أقوى ونمط حياة صحي بدون تنازلات.',
  aboutShortAr: 'منتجات ذكية وعملية مصممة خصيصاً للرياضيين.',
  aboutFullAr: 'متجر APEX للمكملات وبدائل السكر في مصر.',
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
  estimatedDeliveryAr: '2 إلى 3 أيام عمل لجميع محافظات مصر',
  returnPolicySummaryAr: 'استرجاع أو استبدال خلال 14 يوماً بشرط عدم فتح العبوة.',
  currency: 'EGP',
  paymentAccounts: [
    {
      id: 'primary-wallet-instapay',
      number: '01023008628',
      recipientName: 'APEX Store (رقم الهاتف)',
      supportsWallet: true,
      supportsInstaPay: true,
      instructionsAr: 'تحويل عبر إنستا باي برقم الهاتف أو محفظة إلكترونية.',
      isActive: true,
    },
    {
      id: 'secondary-wallet-only',
      number: '01094833047',
      recipientName: 'APEX Store (محفظة فقط)',
      supportsWallet: true,
      supportsInstaPay: false,
      instructionsAr: 'تحويل محفظة إلكترونية فقط.',
      isActive: true,
    },
  ],
  socialLinks: {},
};

export const DEFAULT_ADMIN_PRIVATE_SETTINGS: AdminPrivateSettings = {
  driveFolders: {
    productsFolderId: '1Y7EMNOiXzk-5KFDXETO5cgXMz8yweQUc',
    bannersFolderId: '1sXe_AnDae920wcZgzWjjX_B716zCZZtR',
    paymentProofsFolderId: '1fRIZAVUJlHxdQJL4BH4uZqyfMv3j-UX5',
  },
  lowStockDefaultThreshold: 5,
  emailNotificationsEnabled: true,
};

export function createEmptyAdminSnapshot(): AdminSnapshotData {
  return {
    orders: [],
    products: [],
    categories: [],
    offers: [],
    coupons: [],
    customers: [],
    inventoryLogs: [],
    activityLogs: [],
    analyticsDaily: [],
    publicSettings: DEFAULT_ADMIN_PUBLIC_SETTINGS,
    privateSettings: DEFAULT_ADMIN_PRIVATE_SETTINGS,
  };
}

export function mapAdminOrderDoc(id: string, r: Record<string, unknown>): AdminOrder {
  const method: AdminOrder['paymentMethod'] =
    r.paymentMethod === 'COD' ? 'COD' : r.paymentMethod === 'WALLET' ? 'WALLET' : 'INSTAPAY';
  const paymentType: AdminOrder['paymentType'] =
    r.paymentType === 'COD' || method === 'COD' ? 'COD' : 'ELECTRONIC';
  return {
    ...(r as unknown as AdminOrder),
    orderId: typeof r.orderId === 'string' ? r.orderId : id,
    paymentMethod: method,
    paymentType,
    createdAt: tsToIso(r.createdAt),
    confirmedAt: r.confirmedAt ? tsToIso(r.confirmedAt) : null,
    updatedAt: tsToIso(r.updatedAt),
    statusTimeline: Array.isArray(r.statusTimeline)
      ? (r.statusTimeline as Array<Record<string, unknown>>).map((ev) => ({
          fromStatus: (ev.fromStatus as AdminOrder['orderStatus']) ?? null,
          toStatus: (ev.toStatus as AdminOrder['orderStatus']) ?? 'PENDING',
          actorId: typeof ev.actorId === 'string' ? ev.actorId : undefined,
          actorRole: typeof ev.actorRole === 'string' ? ev.actorRole : undefined,
          note: typeof ev.note === 'string' ? ev.note : null,
          timestamp: tsToIso(ev.timestamp),
        }))
      : [],
  };
}

/** Subscribes to live Firestore orders so incoming customer orders appear immediately in Admin. */
export function subscribeToAdminOrders(
  onOrders: (orders: AdminOrder[]) => void,
  onError?: (err: Error) => void,
): () => void {
  const { db } = getAdminFirebaseClients();
  return onSnapshot(
    collection(db, 'orders'),
    (snap) => {
      const orders = snap.docs
        .map((d) => mapAdminOrderDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onOrders(orders);
    },
    (err) => {
      onError?.(err);
    },
  );
}

export async function fetchAllAdminFirestoreData(): Promise<AdminSnapshotData> {
  const { db } = getAdminFirebaseClients();
  const [
    ordersSnap,
    prodSnap,
    catSnap,
    offerSnap,
    couponSnap,
    usersSnap,
    invSnap,
    actSnap,
    analyticsSnap,
    pubSetSnap,
    privSetSnap,
  ] = await Promise.all([
    getDocs(collection(db, 'orders')),
    getDocs(collection(db, 'products')),
    getDocs(collection(db, 'categories')),
    getDocs(collection(db, 'offers')),
    getDocs(collection(db, 'coupons')),
    getDocs(collection(db, 'users')),
    getDocs(collection(db, 'inventory_logs')),
    getDocs(collection(db, 'activity_logs')),
    getDocs(collection(db, 'analytics_daily')),
    getDoc(doc(db, 'settings', 'public_storefront')),
    getDoc(doc(db, 'settings', 'admin_private')),
  ]);

  const orders: AdminOrder[] = ordersSnap.docs
    .map((d) => mapAdminOrderDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const products: AdminProduct[] = prodSnap.docs
    .map((d) => {
      const r = d.data() as Record<string, unknown>;
      return {
        ...(r as unknown as AdminProduct),
        productId: typeof r.productId === 'string' ? r.productId : d.id,
        reservedQuantity: typeof r.reservedQuantity === 'number' ? r.reservedQuantity : 0,
        soldCount: typeof r.soldCount === 'number' ? r.soldCount : 0,
        createdAt: tsToIso(r.createdAt),
        updatedAt: tsToIso(r.updatedAt),
      };
    })
    .sort((a, b) => a.nameAr.localeCompare(b.nameAr, 'ar'));

  const categories: AdminCategory[] = catSnap.docs
    .map((d) => ({ ...(d.data() as AdminCategory), categoryId: d.id }))
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const offers: AdminOffer[] = offerSnap.docs.map((d) => ({
    ...(d.data() as AdminOffer),
    offerId: d.id,
  }));

  const coupons: AdminCoupon[] = couponSnap.docs.map((d) => ({
    ...(d.data() as AdminCoupon),
    couponId: d.id,
  }));

  const customers: AdminCustomerRecord[] = usersSnap.docs
    .map((d): AdminCustomerRecord => {
      const r = d.data() as Record<string, unknown>;
      const stats = (r.stats as { orderCount?: number; totalConfirmedSpentEgp?: number }) ?? {};
      const role: AdminCustomerRecord['role'] = r.role === 'ADMIN' ? 'ADMIN' : 'CUSTOMER';
      return {
        uid: typeof r.uid === 'string' ? r.uid : d.id,
        name: typeof r.name === 'string' ? r.name : '',
        email: typeof r.email === 'string' ? r.email : '',
        phone: typeof r.phone === 'string' ? r.phone : null,
        role,
        isActive: r.isActive !== false,
        stats: {
          orderCount: typeof stats.orderCount === 'number' ? stats.orderCount : 0,
          totalConfirmedSpentEgp:
            typeof stats.totalConfirmedSpentEgp === 'number' ? stats.totalConfirmedSpentEgp : 0,
        },
        createdAt: tsToIso(r.createdAt),
      };
    })
    .filter((u) => u.role === 'CUSTOMER')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const inventoryLogs: InventoryLogRecord[] = invSnap.docs
    .map((d) => {
      const r = d.data() as Record<string, unknown>;
      return {
        ...(r as unknown as InventoryLogRecord),
        logId: d.id,
        timestamp: tsToIso(r.timestamp),
      };
    })
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  const activityLogs: ActivityLogRecord[] = actSnap.docs
    .map((d) => {
      const r = d.data() as Record<string, unknown>;
      return {
        ...(r as unknown as ActivityLogRecord),
        logId: d.id,
        timestamp: tsToIso(r.timestamp),
      };
    })
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  const analyticsDaily: AnalyticsDailyRecord[] = analyticsSnap.docs
    .map((d) => ({ ...(d.data() as AnalyticsDailyRecord), date: d.id }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const pubRaw = pubSetSnap.exists() ? (pubSetSnap.data() as Partial<AdminPublicSettings>) : {};
  const privRaw = privSetSnap.exists() ? (privSetSnap.data() as Partial<AdminPrivateSettings>) : {};

  return {
    orders,
    products,
    categories,
    offers,
    coupons,
    customers,
    inventoryLogs,
    activityLogs,
    analyticsDaily,
    publicSettings: {
      ...DEFAULT_ADMIN_PUBLIC_SETTINGS,
      ...pubRaw,
      shippingZones: {
        ...DEFAULT_ADMIN_PUBLIC_SETTINGS.shippingZones,
        ...(pubRaw.shippingZones ?? {}),
      },
      codEnabled: typeof pubRaw.codEnabled === 'boolean' ? pubRaw.codEnabled : true,
      paymentAccounts: Array.isArray(pubRaw.paymentAccounts)
        ? pubRaw.paymentAccounts
        : DEFAULT_ADMIN_PUBLIC_SETTINGS.paymentAccounts,
      socialLinks: pubRaw.socialLinks ?? {},
    },
    privateSettings: {
      ...DEFAULT_ADMIN_PRIVATE_SETTINGS,
      ...privRaw,
      driveFolders: {
        ...DEFAULT_ADMIN_PRIVATE_SETTINGS.driveFolders,
        ...(privRaw.driveFolders ?? {}),
      },
    },
  };
}
