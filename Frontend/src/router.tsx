import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter, Navigate, useLocation } from 'react-router-dom';
import { isStaff, useMe } from '@/lib/session';
import { Spinner } from '@/ui';
import { CitizenShell, RouteError } from './pages/shell';
import { HomePage } from './pages/home';
import { IssuePage } from './pages/issue';

const ReportPage = lazy(() => import('./pages/report'));
const MyReportsPage = lazy(() => import('./pages/my-reports'));
const AuthPage = lazy(() => import('./pages/auth'));
const Console = lazy(() => import('./console/console'));

function Lazy({ children }: { children: ReactNode }) {
  return <Suspense fallback={<Spinner />}>{children}</Suspense>;
}

function RequireUser({ children, staff }: { children: ReactNode; staff?: boolean }) {
  const { user, loading } = useMe();
  const loc = useLocation();
  if (loading) return <Spinner />;
  if (!user) return <Navigate to={`/signin?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (staff && !isStaff(user)) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export const router = createBrowserRouter([
  {
    element: <CitizenShell />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'i/:number', element: <IssuePage /> },
      {
        path: 'report',
        element: (
          <RequireUser>
            <Lazy>
              <ReportPage />
            </Lazy>
          </RequireUser>
        ),
      },
      {
        path: 'me',
        element: (
          <RequireUser>
            <Lazy>
              <MyReportsPage />
            </Lazy>
          </RequireUser>
        ),
      },
      { path: 'signin', element: <Lazy><AuthPage mode="signin" /></Lazy> },
      { path: 'signup', element: <Lazy><AuthPage mode="signup" /></Lazy> },
    ],
  },
  {
    path: 'console/*',
    errorElement: <RouteError />,
    element: (
      <RequireUser staff>
        <Lazy>
          <Console />
        </Lazy>
      </RequireUser>
    ),
  },
]);
