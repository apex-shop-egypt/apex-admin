import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AdminRoutes } from '@/app/AdminRoutes';
import { AdminAuthContext, type AdminAuthContextValue } from '@/contexts/AdminAuthContext';
import { isFirebaseConfigured, mapAdminAuthErrorAr } from '@/services/firebase/config';

function renderWithAuthState(authState: AdminAuthContextValue, route = '/') {
  return render(
    <AdminAuthContext.Provider value={authState}>
      <MemoryRouter initialEntries={[route]}>
        <AdminRoutes />
      </MemoryRouter>
    </AdminAuthContext.Provider>,
  );
}

const noopAsync = async () => {};

describe('Admin Firebase Config & RBAC Route Guard', () => {
  it('detects Firebase configuration completeness and translates auth errors to Arabic', () => {
    expect(
      isFirebaseConfigured({
        VITE_FIREBASE_API_KEY: '',
        VITE_FIREBASE_AUTH_DOMAIN: 'apex-610b7.firebaseapp.com',
        VITE_FIREBASE_PROJECT_ID: 'apex-610b7',
        VITE_FIREBASE_APP_ID: '1:442665578464:web:6fabc6d450ad13d0550585',
      }),
    ).toBe(false);

    expect(
      isFirebaseConfigured({
        VITE_FIREBASE_API_KEY: 'AIzaSyTestPublicWebKey',
        VITE_FIREBASE_AUTH_DOMAIN: 'apex-610b7.firebaseapp.com',
        VITE_FIREBASE_PROJECT_ID: 'apex-610b7',
        VITE_FIREBASE_APP_ID: '1:442665578464:web:6fabc6d450ad13d0550585',
      }),
    ).toBe(true);

    expect(mapAdminAuthErrorAr({ code: 'auth/invalid-credential' })).toContain('غير صحيحة');
  });

  it('redirects unauthenticated users to /login when Firebase is active', () => {
    renderWithAuthState(
      {
        isLiveFirebase: true,
        status: 'unauthenticated',
        adminUser: null,
        errorAr: null,
        loginAdmin: async () => false,
        logoutAdmin: noopAsync,
        sendAdminPasswordReset: noopAsync,
      },
      '/orders',
    );
    expect(screen.getByRole('heading', { name: /دخول لوحة الإدارة/i })).toBeInTheDocument();
  });

  it('blocks CUSTOMER or non-admin accounts with 403 Forbidden screen', () => {
    renderWithAuthState(
      {
        isLiveFirebase: true,
        status: 'forbidden',
        adminUser: null,
        errorAr: 'غير مصرح لهذا الحساب (دور العميل لا يملك صلاحية الإدارة).',
        loginAdmin: async () => false,
        logoutAdmin: vi.fn(noopAsync),
        sendAdminPasswordReset: noopAsync,
      },
      '/orders',
    );
    expect(screen.getByText(/403 FORBIDDEN/i)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /غير مصرح لهذا الحساب بدخول لوحة الإدارة/i }),
    ).toBeInTheDocument();
  });

  it('renders admin dashboard shell when authorized ADMIN is signed in', () => {
    renderWithAuthState(
      {
        isLiveFirebase: true,
        status: 'authorized',
        adminUser: {
          uid: 'admin-uid-1',
          email: 'apex.shop.egypt@gmail.com',
          name: 'مدير APEX',
          role: 'ADMIN',
          emailVerified: true,
        },
        errorAr: null,
        loginAdmin: async () => true,
        logoutAdmin: noopAsync,
        sendAdminPasswordReset: noopAsync,
      },
      '/',
    );
    expect(screen.getByText(/مسجل كمدير: apex\.shop\.egypt@gmail\.com/i)).toBeInTheDocument();
    expect(screen.getByText(/ADMIN نشط/i)).toBeInTheDocument();
  });
});
