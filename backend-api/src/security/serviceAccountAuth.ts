import { ApiError } from '@/utils/errors';

const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const DATASTORE_SCOPE = 'https://www.googleapis.com/auth/datastore';

interface CachedAccessToken {
  cacheKey: string;
  token: string;
  expiresAtMs: number;
}

let memoryToken: CachedAccessToken | null = null;

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const normalized = pem.replace(/\\n/g, '\n');
  const clean = normalized
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');

  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * Generates and caches a short-lived GCP OAuth2 Access Token from Service Account credentials
 * strictly via Web Crypto RS256 (compatible with Cloudflare Workers V8 Isolates).
 */
export async function getServiceAccountAccessToken(
  clientEmail: string,
  privateKeyPem: string,
): Promise<string> {
  if (!clientEmail.trim() || !privateKeyPem.trim()) {
    throw new ApiError(
      503,
      'SERVICE_ACCOUNT_NOT_CONFIGURED',
      'بيانات ربط قاعدة البيانات في الخادم غير مكتملة بعد.',
    );
  }

  const nowMs = Date.now();
  if (memoryToken && memoryToken.cacheKey === clientEmail && nowMs < memoryToken.expiresAtMs) {
    return memoryToken.token;
  }

  const keyData = pemToArrayBuffer(privateKeyPem);
  const signingKey = await crypto.subtle.importKey(
    'pkcs8',
    keyData,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );

  const nowSec = Math.floor(nowMs / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64UrlEncode(
    JSON.stringify({
      iss: clientEmail,
      scope: DATASTORE_SCOPE,
      aud: OAUTH_TOKEN_URL,
      iat: nowSec,
      exp: nowSec + 3600,
    }),
  );

  const unsigned = `${header}.${claimSet}`;
  const sig = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    signingKey,
    new TextEncoder().encode(unsigned),
  );
  const assertion = `${unsigned}.${base64UrlEncode(new Uint8Array(sig))}`;

  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  });

  const res = await fetch(OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!res.ok) {
    throw new ApiError(
      503,
      'SERVICE_ACCOUNT_TOKEN_FAILED',
      'تعذر الحصول على تصريح الوصول لقاعدة البيانات.',
    );
  }

  const json = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!json.access_token) {
    throw new ApiError(
      503,
      'SERVICE_ACCOUNT_TOKEN_EMPTY',
      'استجابة تصريح قاعدة البيانات غير صالحة.',
    );
  }

  const ttlMs = Math.max(60, (json.expires_in ?? 3600) - 120) * 1000;
  memoryToken = {
    cacheKey: clientEmail,
    token: json.access_token,
    expiresAtMs: nowMs + ttlMs,
  };

  return json.access_token;
}
