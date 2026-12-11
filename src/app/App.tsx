import { BrowserRouter } from 'react-router-dom';
import { AdminRoutes } from '@/app/AdminRoutes';
import { AdminAuthProvider } from '@/contexts/AdminAuthContext';

export function App() {
  return (
    <AdminAuthProvider>
      <BrowserRouter>
        <AdminRoutes />
      </BrowserRouter>
    </AdminAuthProvider>
  );
}
