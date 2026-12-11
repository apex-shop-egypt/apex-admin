export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly messageAr: string;
  readonly details?: unknown;

  constructor(statusCode: number, code: string, messageAr: string, details?: unknown) {
    super(messageAr);
    this.statusCode = statusCode;
    this.code = code;
    this.messageAr = messageAr;
    this.details = details;
  }
}

export class ConcurrencyConflictError extends ApiError {
  constructor(messageAr = 'حدث تعارض متزامن في المخزون أو البيانات، يرجى المحاولة مجدداً.') {
    super(409, 'CONCURRENCY_CONFLICT', messageAr);
  }
}

export function formatErrorResponse(error: unknown): {
  status: number;
  body: { ok: false; error: { code: string; messageAr: string; details?: unknown } };
} {
  if (error instanceof ApiError) {
    return {
      status: error.statusCode,
      body: {
        ok: false,
        error: {
          code: error.code,
          messageAr: error.messageAr,
          ...(error.details !== undefined ? { details: error.details } : {}),
        },
      },
    };
  }

  return {
    status: 500,
    body: {
      ok: false,
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        messageAr: 'حدث خطأ غير متوقع في الخادم.',
      },
    },
  };
}
