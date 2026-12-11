import { Link, NavLink, Outlet } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Boxes,
  ExternalLink,
  LayoutDashboard,
  Lock,
  LogOut,
  Package,
  Settings,
  ShoppingCart,
  Tag,
  Ticket,
  Users,
} from 'lucide-react';
import { ApexLogoMark } from '@/components/ApexLogoMark';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import { AdminDataProvider, useAdminData } from '@/contexts/AdminDataContext';
import { cn } from '@/utils/format';

function AdminDataStatusBanner() {
  const { errorAr, refreshData, isLoading } = useAdminData();
  if (!errorAr) return null;
  return (
    <div
      role="alert"
      className="border-b border-red-200 bg-red-50 px-5 sm:px-8 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-red-900"
    >
      <span>تعذر تحميل البيانات من Firestore: {errorAr}</span>
      <button
        type="button"
        disabled={isLoading}
        onClick={() => void refreshData()}
        className="rounded-full border border-red-300 bg-white px-3 py-1 font-medium text-red-900 hover:bg-red-100 cursor-pointer disabled:opacity-50"
      >
        إعادة المحاولة
      </button>
    </div>
  );
}

const ADMIN_SECTIONS = [
  { to: '/', label: 'نظرة عامة', icon: LayoutDashboard, end: true },
  { to: '/orders', label: 'الطلبات ومراجعة الدفع', icon: ShoppingCart, end: false },
  { to: '/products', label: 'المنتجات', icon: Package, end: false },
  { to: '/offers', label: 'العروض والباقات', icon: Tag, end: false },
  { to: '/inventory', label: 'المخزون', icon: Boxes, end: false },
  { to: '/coupons', label: 'كوبونات الخصم', icon: Ticket, end: false },
  { to: '/customers', label: 'العملاء', icon: Users, end: false },
  { to: '/analytics', label: 'التحليلات', icon: BarChart3, end: false },
  { to: '/activity-logs', label: 'سجل النشاط', icon: Activity, end: false },
  { to: '/settings', label: 'إعدادات المتجر', icon: Settings, end: false },
];

export function AdminShellLayout() {
  const { isLiveFirebase, adminUser, logoutAdmin } = useAdminAuth();
  const storefrontUrl = import.meta.env.VITE_STOREFRONT_URL || 'http://localhost:5173';

  return (
    <AdminDataProvider>
      <div className="min-h-dvh flex flex-col lg:flex-row bg-bg-commerce text-ink-primary">
        <aside className="w-full lg:w-64 shrink-0 bg-apex-obsidian text-bg-commerce p-4 lg:p-5">
          <div className="flex items-center justify-between lg:mb-6">
            <Link to="/" aria-label="لوحة إدارة APEX">
              <ApexLogoMark />
            </Link>
            <a
              href={storefrontUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-full border border-white/15 px-3 py-1 text-[11px] text-white/80 hover:text-white"
            >
              <span>المتجر</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          <nav aria-label="أقسام لوحة الإدارة" className="mt-4 flex flex-wrap lg:flex-col gap-1.5">
            {ADMIN_SECTIONS.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    cn(
                      'flex shrink-0 items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-xs sm:text-[13px] transition-colors',
                      isActive
                        ? 'bg-apex-gold text-apex-obsidian font-semibold'
                        : 'text-white/75 hover:bg-white/10 hover:text-white',
                    )
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </nav>

          <div className="hidden lg:block mt-8 border-t border-white/10 pt-4 space-y-2">
            {adminUser ? (
              <button
                type="button"
                onClick={() => void logoutAdmin()}
                className="inline-flex items-center gap-2 text-xs text-white/75 hover:text-apex-gold cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>تسجيل الخروج</span>
              </button>
            ) : (
              <Link
                to="/login"
                className="inline-flex items-center gap-2 text-xs text-white/70 hover:text-apex-gold"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>بوابة دخول المدير</span>
              </Link>
            )}
          </div>
        </aside>

        <div className="flex-1 flex flex-col min-w-0">
          {!isLiveFirebase ? (
            <div className="border-b border-amber-200 bg-amber-50 px-5 sm:px-8 py-2 text-xs text-amber-900">
              وضع المعاينة: بانتظار إضافة <code>VITE_FIREBASE_API_KEY</code> في إعدادات Cloudflare{' '}
              <code>Build variables</code> (أو <code>admin/.env.local</code> محلياً) لتفعيل الدخول
              والمزامنة الحية مع مشروع <code>apex-610b7</code>.
            </div>
          ) : null}
          <AdminDataStatusBanner />
          <header className="border-b border-border-hairline bg-white px-5 sm:px-8 py-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-base sm:text-lg font-semibold text-ink-primary">
                برنامج إدارة متجر APEX المستقل
              </h1>
              <p className="text-xs text-ink-muted">
                {adminUser
                  ? `مسجل كمدير: ${adminUser.email}`
                  : 'تطبيق إداري منفصل تماماً عن واجهة العملاء — محمي بـ Firebase Auth + Role RBAC'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {adminUser ? (
                <span className="rounded-full bg-emerald-100 px-3 py-1 text-[11px] font-medium text-emerald-900">
                  ADMIN نشط
                </span>
              ) : (
                <span className="rounded-full bg-amber-100 px-3 py-1 text-[11px] font-medium text-amber-900">
                  تطبيق مستقل (Port 5174)
                </span>
              )}
            </div>
          </header>

          <main className="flex-1 p-5 sm:p-8">
            <Outlet />
          </main>
        </div>
      </div>
    </AdminDataProvider>
  );
}
