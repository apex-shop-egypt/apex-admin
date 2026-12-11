import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AdminRoutes } from '@/app/AdminRoutes';
import { AdminAuthProvider } from '@/contexts/AdminAuthContext';
import { formatEgp } from '@/utils/format';

function renderAdminAt(route: string) {
  return render(
    <AdminAuthProvider>
      <MemoryRouter initialEntries={[route]}>
        <AdminRoutes />
      </MemoryRouter>
    </AdminAuthProvider>,
  );
}

describe('Standalone APEX Admin Dashboard Routes', () => {
  it('formats EGP currency properly inside admin module', () => {
    expect(formatEgp(600)).toBe('600 ج.م');
  });

  it('renders all 10 admin sections and /login route cleanly', () => {
    const cases: Array<[string, RegExp]> = [
      ['/', /نظرة عامة على المتجر/i],
      ['/orders', /إدارة الطلبات ومراجعة إثباتات الدفع/i],
      ['/products', /إدارة المنتجات/i],
      ['/offers', /إدارة العروض والباقات/i],
      ['/inventory', /إدارة المخزون/i],
      ['/coupons', /إدارة كوبونات الخصم/i],
      ['/customers', /إدارة العملاء/i],
      ['/analytics', /التحليلات والرسوم البيانية/i],
      ['/activity-logs', /سجل النشاط الإداري/i],
      ['/settings', /إعدادات المتجر والدفع والشحن/i],
      ['/login', /دخول لوحة الإدارة/i],
    ];

    for (const [path, headingRegex] of cases) {
      const view = renderAdminAt(path);
      expect(screen.getByRole('heading', { name: headingRegex })).toBeInTheDocument();
      view.unmount();
    }
  });
});
