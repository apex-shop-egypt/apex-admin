import { ApiError } from '@/utils/errors';

export type AllowedImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

export const MAX_PAYMENT_PROOF_BYTES = 5 * 1024 * 1024;
export const MAX_CATALOG_MEDIA_BYTES = 4 * 1024 * 1024;

function matchesBytes(bytes: Uint8Array, offset: number, expected: number[]): boolean {
  if (bytes.length < offset + expected.length) return false;
  for (let i = 0; i < expected.length; i++) {
    if (bytes[offset + i] !== expected[i]) return false;
  }
  return true;
}

/**
 * Inspects true binary Magic Bytes rather than trusting file extension or multipart Content-Type.
 * Supports JPEG (FF D8 FF), PNG (89 50 4E 47 0D 0A 1A 0A), and WEBP (RIFF....WEBP).
 */
export function detectImageMimeFromBytes(bytes: Uint8Array): AllowedImageMime | null {
  if (matchesBytes(bytes, 0, [0xff, 0xd8, 0xff])) {
    return 'image/jpeg';
  }
  if (matchesBytes(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return 'image/png';
  }
  if (
    matchesBytes(bytes, 0, [0x52, 0x49, 0x46, 0x46]) &&
    matchesBytes(bytes, 8, [0x57, 0x45, 0x42, 0x50])
  ) {
    return 'image/webp';
  }
  return null;
}

export function validateImageBytes(
  bytes: Uint8Array,
  maxBytes: number = MAX_PAYMENT_PROOF_BYTES,
): { mimeType: AllowedImageMime; sizeBytes: number } {
  if (bytes.byteLength === 0) {
    throw new ApiError(400, 'EMPTY_IMAGE_FILE', 'ملف الصورة المرفق فارغ.');
  }
  if (bytes.byteLength > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    throw new ApiError(
      400,
      'IMAGE_TOO_LARGE',
      `حجم الصورة يتجاوز الحد الأقصى المسموح (${maxMb} ميجابايت).`,
    );
  }

  const detected = detectImageMimeFromBytes(bytes);
  if (!detected) {
    throw new ApiError(
      400,
      'INVALID_IMAGE_FILE',
      'صيغة الملف غير مدعومة أو تالفة — يُسمح فقط بصور JPG أو PNG أو WEBP حقيقية.',
    );
  }

  return { mimeType: detected, sizeBytes: bytes.byteLength };
}
