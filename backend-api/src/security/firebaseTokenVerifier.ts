import type { VerifiedAuthToken } from '@/types';
import { ApiError } from '@/utils/errors';

const GOOGLE_JWK_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

export interface JwkKeyMap {
  [kid: string]: JsonWebKey & { kid?: string };
}

export type JwkLoader = () => Promise<JwkKeyMap>;

let cachedJwks: JwkKeyMap | null = null;
let cachedJwksExpiresAtMs = 0;

function decodeBase64UrlToBytes(input: string): Uint8Array {
  const base64 = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const bytes = decodeBase64UrlToBytes(segment);
  const json = new TextDecoder().decode(bytes);
  return JSON.parse(json) as T;
}

function parseMaxAgeSeconds(cacheControl: string | null): number {
  if (!cacheControl) return 300;
  const match = cacheControl.match(/max-age=(\d+)/i);
  return match ? Math.max(60, Number(match[1])) : 300;
}

/** Fetches and caches Google's SecureToken RS256 JWK keys using standard fetch API. */
export async function loadGoogleSecureTokenJwks(): Promise<JwkKeyMap> {
  const nowMs = Date.now();
  if (cachedJwks && nowMs < cachedJwksExpiresAtMs) {
    return cachedJwks;
  }

  const res = await fetch(GOOGLE_JWK_URL);
  if (!res.ok) {
    throw new ApiError(503, 'JWK_FETCH_FAILED', 'تعذر التحقق من مفاتيح التوقيع العامة حالياً.');
  }

  const payload = (await res.json()) as { keys?: Array<JsonWebKey & { kid?: string }> };
  if (!Array.isArray(payload.keys) || payload.keys.length === 0) {
    throw new ApiError(503, 'JWK_EMPTY', 'استجابة مفاتيح التوقيع غير مكتملة.');
  }

  const map: JwkKeyMap = {};
  for (const key of payload.keys) {
    if (key.kid) {
      map[key.kid] = key;
    }
  }

  const maxAgeSec = parseMaxAgeSeconds(res.headers.get('cache-control'));
  cachedJwks = map;
  cachedJwksExpiresAtMs = nowMs + maxAgeSec * 1000;
  return map;
}

interface JwtHeader {
  alg?: string;
  kid?: string;
}

interface FirebaseJwtPayload {
  iss?: string;
  aud?: string;
  sub?: string;
  exp?: number;
  iat?: number;
  email?: string;
  email_verified?: boolean;
  name?: string;
}

/**
 * Cryptographically verifies a Firebase ID Token (RS256) via Web Crypto API and validates claims.
 */
export async function verifyFirebaseIdToken(
  token: string,
  projectId: string,
  jwkLoader: JwkLoader = loadGoogleSecureTokenJwks,
  nowSec: number = Math.floor(Date.now() / 1000),
): Promise<VerifiedAuthToken> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new ApiError(401, 'INVALID_TOKEN_FORMAT', 'رمز المصادقة غير صالح.');
  }

  const [headerSeg, payloadSeg, sigSeg] = parts;
  let header: JwtHeader;
  let payload: FirebaseJwtPayload;
  try {
    header = decodeBase64UrlJson<JwtHeader>(headerSeg);
    payload = decodeBase64UrlJson<FirebaseJwtPayload>(payloadSeg);
  } catch {
    throw new ApiError(401, 'INVALID_TOKEN_ENCODING', 'تعذر فك رمز المصادقة.');
  }

  if (header.alg !== 'RS256' || !header.kid) {
    throw new ApiError(401, 'INVALID_TOKEN_ALG', 'خوارزمية توقيع رمز المصادقة غير مدعومة.');
  }

  const jwks = await jwkLoader();
  const jwk = jwks[header.kid];
  if (!jwk) {
    throw new ApiError(401, 'UNKNOWN_TOKEN_KID', 'مفتاح التوقيع غير معروف أو منتهي.');
  }

  let cryptoKey: CryptoKey;
  try {
    cryptoKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
  } catch {
    throw new ApiError(401, 'INVALID_JWK', 'تعذر استيراد مفتاح التحقق.');
  }

  const signingInput = new TextEncoder().encode(`${headerSeg}.${payloadSeg}`);
  const signatureBytes = decodeBase64UrlToBytes(sigSeg);
  const validSig = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    signatureBytes,
    signingInput,
  );
  if (!validSig) {
    throw new ApiError(401, 'INVALID_TOKEN_SIGNATURE', 'توقيع رمز المصادقة غير صحيح.');
  }

  const expectedIss = `https://securetoken.google.com/${projectId}`;
  if (payload.iss !== expectedIss || payload.aud !== projectId) {
    throw new ApiError(401, 'INVALID_TOKEN_CLAIMS', 'رمز المصادقة لا ينتمي لهذا المشروع.');
  }

  if (typeof payload.sub !== 'string' || !payload.sub.trim() || payload.sub.length > 128) {
    throw new ApiError(401, 'INVALID_TOKEN_SUB', 'معرف المستخدم داخل الرمز غير صالح.');
  }

  if (typeof payload.exp !== 'number' || payload.exp <= nowSec - 5) {
    throw new ApiError(401, 'TOKEN_EXPIRED', 'انتهت صلاحية الجلسة، يرجى إعادة تسجيل الدخول.');
  }

  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 30) {
    throw new ApiError(401, 'TOKEN_NOT_YET_VALID', 'توقيت إصدار رمز المصادقة غير صالح.');
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : '',
    emailVerified: payload.email_verified === true,
    name: typeof payload.name === 'string' ? payload.name : undefined,
  };
}
