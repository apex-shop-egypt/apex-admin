import { getAdminFirebaseClients } from '@/services/firebase/client';
import type {
  AdminCategory,
  AdminCoupon,
  AdminOffer,
  AdminOrder,
  AdminPrivateSettings,
  AdminProduct,
  AdminPublicSettings,
  OrderStatus,
} from '@/types/admin';

export function getAdminApiBaseUrl(): string {
  return (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '');
}

export function resolveAdminMediaUrl(rawUrl?: string | null): string {
  const url = (rawUrl ?? '').trim();
  if (!url) return '';
  if (url.startsWith('/api/v1/media/')) {
    const base = getAdminApiBaseUrl();
    return base ? `${base}${url}` : url;
  }
  const driveFileMatch = url.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]{8,})/);
  if (driveFileMatch?.[1]) {
    const base = getAdminApiBaseUrl();
    return base
      ? `${base}/api/v1/media/${driveFileMatch[1]}`
      : `/api/v1/media/${driveFileMatch[1]}`;
  }
  const driveIdMatch = url.match(/drive\.google\.com\/(?:open|uc)\?[^#]*id=([a-zA-Z0-9_-]{8,})/);
  if (driveIdMatch?.[1]) {
    const base = getAdminApiBaseUrl();
    return base ? `${base}/api/v1/media/${driveIdMatch[1]}` : `/api/v1/media/${driveIdMatch[1]}`;
  }
  if (url.startsWith('/') || /^https?:\/\//i.test(url) || url.startsWith('data:')) {
    return encodeURI(url);
  }
  return url;
}

export const ADMIN_MEDIA_FALLBACK_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160"><rect width="160" height="160" rx="20" fill="#EFEAE2"/><path d="M80 42L108 104H92L80 76L68 104H52L80 42Z" fill="#B8862D"/><text x="80" y="132" text-anchor="middle" font-family="sans-serif" font-size="12" font-weight="600" fill="#5D564E">APEX</text></svg>',
  );

async function getAdminAuthHeaders(): Promise<Record<string, string>> {
  const { auth } = getAdminFirebaseClients();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('انتهت جلسة الدخول — يرجى إعادة تسجيل الدخول كمدير.');
  }
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
  };
}

async function requestAdminJson<T>(
  path: string,
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  body?: unknown,
): Promise<T> {
  const baseUrl = getAdminApiBaseUrl();
  if (!baseUrl) {
    throw new Error('لم يتم ضبط رابط الخادم الخلفي (VITE_API_BASE_URL).');
  }
  const headers = await getAdminAuthHeaders();
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = (await res.json().catch(() => null)) as
    (T & { ok?: boolean; error?: { message?: string; messageAr?: string } }) | null;
  if (!res.ok) {
    throw new Error(
      json?.error?.messageAr || json?.error?.message || `فشلت العملية (${res.status}).`,
    );
  }
  return json as T;
}

export const adminApi = {
  confirmOrder: (orderId: string, internalNotes?: string) =>
    requestAdminJson<{ ok: boolean; order: AdminOrder }>(
      `/api/v1/admin/orders/${orderId}/confirm`,
      'POST',
      { internalNotes },
    ),

  rejectOrder: (orderId: string, rejectionReason: string, internalNotes?: string) =>
    requestAdminJson<{ ok: boolean; order: AdminOrder }>(
      `/api/v1/admin/orders/${orderId}/reject`,
      'POST',
      { rejectionReason, internalNotes },
    ),

  updateOrderStatus: (
    orderId: string,
    payload: {
      toStatus: Extract<OrderStatus, 'PROCESSING' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED'>;
      note?: string;
      carrier?: string;
      trackingNumber?: string;
    },
  ) =>
    requestAdminJson<{ ok: boolean; order: AdminOrder }>(
      `/api/v1/admin/orders/${orderId}/status`,
      'PATCH',
      payload,
    ),

  fetchPaymentProofBlobUrl: async (orderId: string): Promise<string> => {
    const baseUrl = getAdminApiBaseUrl();
    if (!baseUrl) {
      throw new Error('لم يتم ضبط رابط الخادم الخلفي (VITE_API_BASE_URL).');
    }
    const headers = await getAdminAuthHeaders();
    const res = await fetch(`${baseUrl}/api/v1/admin/orders/${orderId}/payment-proof`, {
      method: 'GET',
      headers,
    });
    if (!res.ok) {
      const errJson = (await res.json().catch(() => null)) as {
        error?: { message?: string; messageAr?: string };
      } | null;
      throw new Error(
        errJson?.error?.messageAr || errJson?.error?.message || 'تعذر تحميل صورة إثبات الدفع.',
      );
    }
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  },

  uploadCatalogMedia: async (
    file: File,
    targetFolder: 'PRODUCTS' | 'BANNERS' = 'PRODUCTS',
  ): Promise<{ fileId: string; proxyUrl: string }> => {
    const baseUrl = getAdminApiBaseUrl();
    if (!baseUrl) {
      throw new Error('لم يتم ضبط رابط الخادم الخلفي (VITE_API_BASE_URL).');
    }
    const headers = await getAdminAuthHeaders();
    const form = new FormData();
    form.append('file', file);
    form.append('targetFolder', targetFolder);

    const res = await fetch(`${baseUrl}/api/v1/admin/media/upload`, {
      method: 'POST',
      headers,
      body: form,
    });
    const json = (await res.json().catch(() => null)) as {
      ok?: boolean;
      fileId?: string;
      proxyUrl?: string;
      error?: { message?: string; messageAr?: string };
    } | null;
    if (!res.ok || !json?.fileId || !json?.proxyUrl) {
      throw new Error(
        json?.error?.messageAr || json?.error?.message || 'فشل رفع الصورة إلى Google Drive.',
      );
    }
    return { fileId: json.fileId, proxyUrl: json.proxyUrl };
  },

  createProduct: (
    payload: Omit<
      AdminProduct,
      | 'priceEgp'
      | 'discountPercentage'
      | 'activeOfferId'
      | 'reservedQuantity'
      | 'soldCount'
      | 'createdAt'
      | 'updatedAt'
      | 'productId'
    > & { productId?: string },
  ) =>
    requestAdminJson<{ ok: boolean; product: AdminProduct }>(
      '/api/v1/admin/products',
      'POST',
      payload,
    ),

  updateProduct: (productId: string, payload: Partial<AdminProduct>) =>
    requestAdminJson<{ ok: boolean; product: AdminProduct }>(
      `/api/v1/admin/products/${productId}`,
      'PUT',
      payload,
    ),

  toggleProductArchive: (productId: string) =>
    requestAdminJson<{ ok: boolean; product: AdminProduct }>(
      `/api/v1/admin/products/${productId}/archive`,
      'PATCH',
    ),

  deleteOrder: (orderId: string) =>
    requestAdminJson<{ ok: boolean; deletedOrderId: string; orderNumber: string }>(
      `/api/v1/admin/orders/${encodeURIComponent(orderId)}`,
      'DELETE',
    ),

  deleteCustomer: (uid: string, deleteOrders = false) =>
    requestAdminJson<{ ok: boolean; deletedUid: string; deletedOrdersCount: number }>(
      `/api/v1/admin/customers/${encodeURIComponent(uid)}?deleteOrders=${deleteOrders ? 'true' : 'false'}`,
      'DELETE',
    ),

  deleteProduct: (productId: string) =>
    requestAdminJson<{ ok: boolean }>(
      `/api/v1/admin/products/${encodeURIComponent(productId)}`,
      'DELETE',
    ),

  deleteCategory: (categoryId: string) =>
    requestAdminJson<{ ok: boolean }>(
      `/api/v1/admin/categories/${encodeURIComponent(categoryId)}`,
      'DELETE',
    ),

  deleteActivityLog: (logId: string) =>
    requestAdminJson<{ ok: boolean }>(
      `/api/v1/admin/activity-logs/${encodeURIComponent(logId)}`,
      'DELETE',
    ),

  createCategory: (payload: Omit<AdminCategory, 'categoryId'> & { categoryId?: string }) =>
    requestAdminJson<{ ok: boolean; category: AdminCategory }>(
      '/api/v1/admin/categories',
      'POST',
      payload,
    ),

  createOffer: (
    payload: Omit<AdminOffer, 'offerId' | 'discountPercentage' | 'savingsEgp'> & {
      offerId?: string;
    },
  ) =>
    requestAdminJson<{ ok: boolean; offer: AdminOffer }>('/api/v1/admin/offers', 'POST', payload),

  updateOffer: (offerId: string, payload: Partial<AdminOffer>) =>
    requestAdminJson<{ ok: boolean; offer: AdminOffer }>(
      `/api/v1/admin/offers/${offerId}`,
      'PUT',
      payload,
    ),

  deleteOffer: (offerId: string) =>
    requestAdminJson<{ ok: boolean }>(`/api/v1/admin/offers/${offerId}`, 'DELETE'),

  adjustInventory: (productId: string, delta: number, note: string) =>
    requestAdminJson<{ ok: boolean; product: AdminProduct }>(
      '/api/v1/admin/inventory/adjust',
      'POST',
      { productId, delta, note },
    ),

  createCoupon: (payload: Omit<AdminCoupon, 'couponId' | 'usedCount'>) =>
    requestAdminJson<{ ok: boolean; coupon: AdminCoupon }>(
      '/api/v1/admin/coupons',
      'POST',
      payload,
    ),

  updateCoupon: (code: string, payload: Omit<AdminCoupon, 'couponId' | 'usedCount'>) =>
    requestAdminJson<{ ok: boolean; coupon: AdminCoupon }>(
      `/api/v1/admin/coupons/${encodeURIComponent(code)}`,
      'PUT',
      payload,
    ),

  deleteCoupon: (code: string) =>
    requestAdminJson<{ ok: boolean }>(
      `/api/v1/admin/coupons/${encodeURIComponent(code)}`,
      'DELETE',
    ),

  savePublicSettings: (payload: Omit<AdminPublicSettings, 'currency'>) =>
    requestAdminJson<{ ok: boolean; settings: AdminPublicSettings }>(
      '/api/v1/admin/settings/public',
      'PUT',
      payload,
    ),

  savePrivateSettings: (payload: AdminPrivateSettings) =>
    requestAdminJson<{ ok: boolean; settings: AdminPrivateSettings }>(
      '/api/v1/admin/settings/private',
      'PUT',
      payload,
    ),
};
