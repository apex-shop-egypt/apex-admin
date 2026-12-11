import { Navigate, Outlet } from 'react-router-dom';
import { LogOut, ShieldAlert } from 'lucide-react';
import { useAdminAuth } from '@/contexts/AdminAuthContext';

export function AdminProtectedRoute() {
  const { status, errorAr, logoutAdmin } = useAdminAuth();

  if (status === 'loading') {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-bg-commerce px-4">
        <div className="rounded-2xl border border-border-hairline bg-white px-6 py-5 text-sm text-ink-secondary">
          جاري التحقق من صلاحيات المدير...
        </div>
      </div>
    );
  }

  if (status === 'unauthenticated') {
    return <Navigate to="/login" replace />;
  }

  if (status === 'forbidden') {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-apex-obsidian px-4">
        <div className="w-full max-w-md rounded-[24px] border border-red-400/30 bg-white p-7 text-center space-y-4 shadow-2xl">
          <ShieldAlert className="mx-auto h-11 w-11 text-red-700" />
          <p className="text-xs font-semibold tracking-wider text-red-700 uppercase">
            403 FORBIDDEN
          </p>
          <h1 className="text-xl font-semibold text-ink-primary">
            غير مصرح لهذا الحساب بدخول لوحة الإدارة
          </h1>
          <p className="text-xs leading-relaxed text-ink-secondary">
            {errorAr ??
              'يقتصر الوصول إلى هذه اللوحة على حسابات الإدارة المعتمدة والمفعّلة بالبريد الإلكتروني.'}
          </p>
          <button
            type="button"
            onClick={() => void logoutAdmin()}
            className="inline-flex items-center gap-2 rounded-full bg-apex-obsidian px-6 py-2.5 text-xs font-semibold text-apex-gold cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </div>
    );
  }

  return <Outlet />;
}
