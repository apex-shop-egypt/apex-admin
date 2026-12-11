import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { getAdminFirebaseClients } from '@/services/firebase/client';
import { isFirebaseConfigured, mapAdminAuthErrorAr } from '@/services/firebase/config';

export type AdminAuthStatus =
  'loading' | 'unauthenticated' | 'forbidden' | 'authorized' | 'preview_unconfigured';

export interface AdminUserProfile {
  uid: string;
  email: string;
  name: string;
  role: 'ADMIN';
  emailVerified: boolean;
}

export interface AdminAuthContextValue {
  isLiveFirebase: boolean;
  status: AdminAuthStatus;
  adminUser: AdminUserProfile | null;
  errorAr: string | null;
  loginAdmin: (email: string, password: string) => Promise<boolean>;
  logoutAdmin: () => Promise<void>;
  sendAdminPasswordReset: (email: string) => Promise<void>;
}

const AdminAuthContext = createContext<AdminAuthContextValue | undefined>(undefined);

export function AdminAuthProvider({ children }: { children: ReactNode }) {
  const isLiveFirebase = isFirebaseConfigured();

  const [status, setStatus] = useState<AdminAuthStatus>(
    isLiveFirebase ? 'loading' : 'preview_unconfigured',
  );
  const [adminUser, setAdminUser] = useState<AdminUserProfile | null>(null);
  const [errorAr, setErrorAr] = useState<string | null>(null);

  useEffect(() => {
    if (!isLiveFirebase) return;
    const { auth, db } = getAdminFirebaseClients();

    const unsub = onAuthStateChanged(auth, (fbUser) => {
      if (!fbUser) {
        setAdminUser(null);
        setErrorAr(null);
        setStatus('unauthenticated');
        return;
      }

      if (!fbUser.emailVerified) {
        setAdminUser(null);
        setErrorAr('يجب تفعيل البريد الإلكتروني لحساب الإدارة أولاً.');
        setStatus('forbidden');
        return;
      }

      setStatus('loading');
      void getDoc(doc(db, 'users', fbUser.uid))
        .then((snap) => {
          if (!snap.exists()) {
            setAdminUser(null);
            setErrorAr('لا يوجد ملف صلاحيات لهذا الحساب.');
            setStatus('forbidden');
            return;
          }
          const data = snap.data() as Record<string, unknown>;
          const isValidAdmin = data.role === 'ADMIN' && data.isActive === true;
          if (!isValidAdmin) {
            setAdminUser(null);
            setErrorAr('غير مصرح لهذا الحساب (دور العميل لا يملك صلاحية الإدارة).');
            setStatus('forbidden');
            return;
          }

          setAdminUser({
            uid: fbUser.uid,
            email: typeof data.email === 'string' ? data.email : (fbUser.email ?? ''),
            name: typeof data.name === 'string' ? data.name : (fbUser.displayName ?? 'مدير APEX'),
            role: 'ADMIN',
            emailVerified: fbUser.emailVerified,
          });
          setErrorAr(null);
          setStatus('authorized');
        })
        .catch(() => {
          setAdminUser(null);
          setErrorAr('تعذر التحقق من صلاحية الإدارة في قاعدة البيانات.');
          setStatus('forbidden');
        });
    });

    return () => unsub();
  }, [isLiveFirebase]);

  const loginAdmin = useCallback(
    async (email: string, password: string): Promise<boolean> => {
      if (!isLiveFirebase) {
        setErrorAr('وضع معاينة — يرجى إضافة VITE_FIREBASE_API_KEY لتفعيل الدخول الحقيقي.');
        return false;
      }
      setErrorAr(null);
      try {
        const { auth } = getAdminFirebaseClients();
        await signInWithEmailAndPassword(auth, email.trim(), password);
        return true;
      } catch (err) {
        setErrorAr(mapAdminAuthErrorAr(err));
        return false;
      }
    },
    [isLiveFirebase],
  );

  const logoutAdmin = useCallback(async () => {
    if (!isLiveFirebase) return;
    const { auth } = getAdminFirebaseClients();
    await signOut(auth);
  }, [isLiveFirebase]);

  const sendAdminPasswordReset = useCallback(
    async (email: string) => {
      if (!isLiveFirebase) return;
      try {
        const { auth } = getAdminFirebaseClients();
        await sendPasswordResetEmail(auth, email.trim());
      } catch (err) {
        throw new Error(mapAdminAuthErrorAr(err));
      }
    },
    [isLiveFirebase],
  );

  const value = useMemo<AdminAuthContextValue>(
    () => ({
      isLiveFirebase,
      status,
      adminUser,
      errorAr,
      loginAdmin,
      logoutAdmin,
      sendAdminPasswordReset,
    }),
    [isLiveFirebase, status, adminUser, errorAr, loginAdmin, logoutAdmin, sendAdminPasswordReset],
  );

  return <AdminAuthContext.Provider value={value}>{children}</AdminAuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAdminAuth(): AdminAuthContextValue {
  const ctx = useContext(AdminAuthContext);
  if (!ctx) throw new Error('useAdminAuth must be used inside AdminAuthProvider');
  return ctx;
}

export { AdminAuthContext };
