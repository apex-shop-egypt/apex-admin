import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import {
  createEmptyAdminSnapshot,
  fetchAllAdminFirestoreData,
  subscribeToAdminOrders,
  type AdminSnapshotData,
} from '@/services/adminFirestore';

interface AdminDataContextValue {
  snapshot: AdminSnapshotData;
  isLoading: boolean;
  errorAr: string | null;
  lastLoadedAt: string | null;
  refreshData: () => Promise<void>;
}

const AdminDataContext = createContext<AdminDataContextValue | undefined>(undefined);

export function AdminDataProvider({ children }: { children: ReactNode }) {
  const { isLiveFirebase, status } = useAdminAuth();
  const [snapshot, setSnapshot] = useState<AdminSnapshotData>(createEmptyAdminSnapshot);
  const [isLoading, setIsLoading] = useState(false);
  const [errorAr, setErrorAr] = useState<string | null>(null);
  const [lastLoadedAt, setLastLoadedAt] = useState<string | null>(null);

  const refreshData = useCallback(async () => {
    if (!isLiveFirebase || status !== 'authorized' || import.meta.env.VITEST) {
      return;
    }
    setIsLoading(true);
    setErrorAr(null);
    try {
      const next = await fetchAllAdminFirestoreData();
      setSnapshot(next);
      setLastLoadedAt(new Date().toISOString());
    } catch (err) {
      setErrorAr(
        err instanceof Error
          ? err.message
          : 'تعذر تحميل بيانات الإدارة من Firestore. تحقق من اتصالك والصلاحيات.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [isLiveFirebase, status]);

  useEffect(() => {
    if (!isLiveFirebase || status !== 'authorized' || import.meta.env.VITEST) {
      return;
    }
    void refreshData();
    const unsubOrders = subscribeToAdminOrders(
      (liveOrders) => {
        setSnapshot((prev) => ({ ...prev, orders: liveOrders }));
        setLastLoadedAt(new Date().toISOString());
      },
      (err) => {
        setErrorAr(err.message || 'تعذر مزامنة الطلبات الحية من Firestore.');
      },
    );
    return () => unsubOrders();
  }, [isLiveFirebase, status, refreshData]);

  const value = useMemo<AdminDataContextValue>(
    () => ({
      snapshot,
      isLoading,
      errorAr,
      lastLoadedAt,
      refreshData,
    }),
    [snapshot, isLoading, errorAr, lastLoadedAt, refreshData],
  );

  return <AdminDataContext.Provider value={value}>{children}</AdminDataContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAdminData(): AdminDataContextValue {
  const ctx = useContext(AdminDataContext);
  if (!ctx) throw new Error('useAdminData must be used inside AdminDataProvider');
  return ctx;
}
