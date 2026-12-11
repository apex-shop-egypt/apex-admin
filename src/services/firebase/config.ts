export interface FirebaseEnvInput {
  VITE_FIREBASE_API_KEY?: string;
  VITE_FIREBASE_AUTH_DOMAIN?: string;
  VITE_FIREBASE_PROJECT_ID?: string;
  VITE_FIREBASE_STORAGE_BUCKET?: string;
  VITE_FIREBASE_MESSAGING_SENDER_ID?: string;
  VITE_FIREBASE_APP_ID?: string;
}

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
}

/** Reads Firebase public web configuration from Vite env for the standalone Admin app. */
export function getFirebaseEnvConfig(env: FirebaseEnvInput = import.meta.env): FirebaseWebConfig {
  return {
    apiKey: (env.VITE_FIREBASE_API_KEY ?? '').trim(),
    authDomain: (env.VITE_FIREBASE_AUTH_DOMAIN ?? '').trim(),
    projectId: (env.VITE_FIREBASE_PROJECT_ID ?? '').trim(),
    storageBucket: (env.VITE_FIREBASE_STORAGE_BUCKET ?? '').trim(),
    messagingSenderId: (env.VITE_FIREBASE_MESSAGING_SENDER_ID ?? '').trim(),
    appId: (env.VITE_FIREBASE_APP_ID ?? '').trim(),
  };
}

/** Returns true only when required Firebase Web SDK env keys are configured. */
export function isFirebaseConfigured(env: FirebaseEnvInput = import.meta.env): boolean {
  const cfg = getFirebaseEnvConfig(env);
  return Boolean(cfg.apiKey && cfg.authDomain && cfg.projectId && cfg.appId);
}

const ADMIN_AUTH_ERRORS_AR: Record<string, string> = {
  'auth/invalid-credential': 'بيانات الدخول غير صحيحة.',
  'auth/wrong-password': 'كلمة المرور غير صحيحة.',
  'auth/user-not-found': 'لا يوجد حساب إداري مسجل بهذا البريد.',
  'auth/invalid-email': 'صيغة البريد الإلكتروني غير صحيحة.',
  'auth/too-many-requests': 'تم حظر المحاولات مؤقتاً لكثرة الطلبات. انتظر قليلاً ثم أعد المحاولة.',
  'auth/network-request-failed': 'تعذر الاتصال بالشبكة. تحقق من الإنترنت.',
  'auth/user-disabled': 'تم تعطيل هذا الحساب.',
};

/** Maps Firebase Auth errors to clear Arabic messages inside the Admin Dashboard. */
export function mapAdminAuthErrorAr(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';
  return ADMIN_AUTH_ERRORS_AR[code] ?? 'تعذر إتمام تسجيل الدخول. تأكد من الصلاحيات وحاول مجدداً.';
}
