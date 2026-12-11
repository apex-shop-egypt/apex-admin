import type { MiddlewareHandler } from 'hono';
import { type JwkLoader, verifyFirebaseIdToken } from '@/security/firebaseTokenVerifier';
import type { Env, FirestoreStore, UserDoc, VerifiedAuthToken } from '@/types';
import { ApiError } from '@/utils/errors';

export interface AuthVariables {
  authToken: VerifiedAuthToken;
  adminUser?: UserDoc;
}

function extractBearerToken(headerValue: string | undefined): string {
  if (!headerValue) {
    throw new ApiError(401, 'MISSING_AUTH_HEADER', 'يرجى تسجيل الدخول أولاً.');
  }
  const match = headerValue.match(/^Bearer\s+(.+)$/i);
  if (!match || !match[1]) {
    throw new ApiError(401, 'INVALID_AUTH_HEADER', 'صيغة ترويسة المصادقة غير صحيحة.');
  }
  return match[1].trim();
}

export function requireAuth(
  jwkLoader?: JwkLoader,
): MiddlewareHandler<{ Bindings: Env; Variables: AuthVariables }> {
  return async (c, next) => {
    const rawToken = extractBearerToken(c.req.header('Authorization'));
    const projectId = (c.env.FIREBASE_PROJECT_ID || '').trim();
    if (!projectId) {
      throw new ApiError(500, 'MISSING_PROJECT_ID', 'معرف مشروع Firebase غير مضبوط في الخادم.');
    }

    const verified = await verifyFirebaseIdToken(rawToken, projectId, jwkLoader);
    c.set('authToken', verified);
    await next();
  };
}

export function requireVerifiedCustomer(): MiddlewareHandler<{
  Bindings: Env;
  Variables: AuthVariables;
}> {
  return async (c, next) => {
    const token = c.get('authToken');
    if (!token) {
      throw new ApiError(401, 'UNAUTHORIZED', 'يرجى تسجيل الدخول أولاً.');
    }
    if (!token.emailVerified) {
      throw new ApiError(
        403,
        'EMAIL_NOT_VERIFIED',
        'يجب تفعيل بريدك الإلكتروني أولاً قبل إتمام أي طلب.',
      );
    }
    await next();
  };
}

export function requireAdmin(
  getStore: (env: Env) => FirestoreStore,
): MiddlewareHandler<{ Bindings: Env; Variables: AuthVariables }> {
  return async (c, next) => {
    const token = c.get('authToken');
    if (!token) {
      throw new ApiError(401, 'UNAUTHORIZED', 'يرجى تسجيل الدخول أولاً.');
    }
    if (!token.emailVerified) {
      throw new ApiError(
        403,
        'EMAIL_NOT_VERIFIED',
        'حساب الإدارة يجب أن يكون مفعّل البريد الإلكتروني.',
      );
    }

    const store = getStore(c.env);
    const userDoc = await store.getDoc<UserDoc>('users', token.uid);
    if (!userDoc || userDoc.data.role !== 'ADMIN' || userDoc.data.isActive !== true) {
      throw new ApiError(
        403,
        'FORBIDDEN_ADMIN_ONLY',
        'غير مصرح لهذا الحساب بتنفيذ عمليات الإدارة.',
      );
    }

    c.set('adminUser', userDoc.data);
    await next();
  };
}
