import type {
  DriveFileResult,
  DriveStorageProvider,
  DriveUploadResult,
  Env,
  OrderStatus,
  PaymentMethod,
} from '@/types';
import { ApiError } from '@/utils/errors';

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (const b of bytes) {
    hex += b.toString(16).padStart(2, '0');
  }
  return hex;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return bytesToHex(new Uint8Array(digest));
}

async function signHmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return bytesToHex(new Uint8Array(sig));
}

/**
 * Signed HMAC-SHA256 bridge for communicating securely with Google Apps Script Web App
 * (since Apps Script strips Authorization headers). Prepared for Phase 5 live integration.
 */
export class GasHmacDriveProvider implements DriveStorageProvider {
  private readonly webAppUrl: string;
  private readonly sharedSecret: string;

  constructor(env: Env) {
    this.webAppUrl = (env.GAS_WEBAPP_URL ?? '').trim();
    this.sharedSecret = (env.GAS_SHARED_SECRET ?? '').trim();
  }

  private assertConfigured(): void {
    if (!this.webAppUrl || !this.sharedSecret) {
      throw new ApiError(
        503,
        'DRIVE_NOT_CONFIGURED',
        'تكامل Google Drive غير مفعّل بعد على الخادم (المرحلة 5).',
      );
    }
  }

  private async invokeSignedAction<T>(
    action: string,
    payload: Record<string, unknown>,
  ): Promise<T> {
    this.assertConfigured();
    const payloadBase64 = bytesToBase64(new TextEncoder().encode(JSON.stringify(payload)));
    const timestamp = Date.now();
    const nonce = crypto.randomUUID();
    const payloadHash = await sha256Hex(payloadBase64);
    const signingInput = `${timestamp}.${nonce}.${action}.${payloadHash}`;
    const signature = await signHmacSha256Hex(this.sharedSecret, signingInput);

    const res = await fetch(this.webAppUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        timestamp,
        nonce,
        action,
        payload: payloadBase64,
        signature,
      }),
    });

    if (!res.ok) {
      throw new ApiError(502, 'DRIVE_BRIDGE_ERROR', 'تعذر التواصل مع خدمة تخزين الصور.');
    }

    const json = (await res.json()) as { ok?: boolean; data?: T; error?: string };
    if (!json.ok || !json.data) {
      throw new ApiError(502, 'DRIVE_ACTION_FAILED', json.error || 'فشلت عملية تخزين الصورة.');
    }
    return json.data;
  }

  async uploadPaymentProof(input: {
    orderId: string;
    orderNumber: string;
    folderId: string;
    fileName: string;
    mimeType: string;
    bytes: Uint8Array;
  }): Promise<DriveUploadResult> {
    return this.invokeSignedAction<DriveUploadResult>('UPLOAD_PAYMENT_PROOF', {
      orderId: input.orderId,
      orderNumber: input.orderNumber,
      folderId: input.folderId,
      fileName: input.fileName,
      mimeType: input.mimeType,
      contentBase64: bytesToBase64(input.bytes),
    });
  }

  async uploadCatalogMedia(input: {
    targetFolder: 'PRODUCTS' | 'BANNERS';
    folderId: string;
    fileName: string;
    mimeType: string;
    bytes: Uint8Array;
  }): Promise<DriveUploadResult> {
    return this.invokeSignedAction<DriveUploadResult>('UPLOAD_PRODUCT_MEDIA', {
      targetFolder: input.targetFolder,
      folderId: input.folderId,
      fileName: input.fileName,
      mimeType: input.mimeType,
      contentBase64: bytesToBase64(input.bytes),
    });
  }

  async fetchPrivateFile(fileId: string): Promise<DriveFileResult> {
    const res = await this.invokeSignedAction<{ mimeType: string; contentBase64: string }>(
      'GET_PRIVATE_FILE',
      { fileId },
    );
    return {
      mimeType: res.mimeType,
      bytes: base64ToBytes(res.contentBase64),
    };
  }

  async fetchPublicMedia(fileId: string): Promise<DriveFileResult> {
    const res = await this.invokeSignedAction<{ mimeType: string; contentBase64: string }>(
      'GET_PUBLIC_MEDIA',
      { fileId },
    );
    return {
      mimeType: res.mimeType,
      bytes: base64ToBytes(res.contentBase64),
    };
  }

  async logOrderToSheet(input: {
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
  }): Promise<void> {
    if (!this.webAppUrl || !this.sharedSecret) return;
    await this.invokeSignedAction<{ logged: boolean }>('LOG_ORDER', input).catch(() => {
      // Non-blocking audit log mirror to Google Sheet
    });
  }
}
