import { LogOut, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { isRouteErrorResponse, Link, NavLink, Outlet, useLocation, useNavigate, useRouteError } from 'react-router-dom';
import { useLiveUpdates } from '@/lib/live';
import { isStaff, useLogout, useMe } from '@/lib/session';
import { Avatar, buttonClass, cx } from '@/ui';

export function Wordmark({ className }: { className?: string }) {
  return (
    <Link to="/" className={cx('flex items-center gap-2', className)} aria-label="Sahayata home">
      <img src="/sahayata-logo.jpg" alt="" className="size-8 rounded-[7px] object-cover object-[50%_30%]" />
      <span className="headline text-[21px] font-semibold text-teal">Sahayata</span>
    </Link>
  );
}

function UserMenu() {
  const { user } = useMe();
  const logout = useLogout();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  if (!user) return null;
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="Account menu"
        className="flex items-center rounded-full ring-offset-2 hover:ring-2 hover:ring-line"
      >
        <Avatar name={user.fullName} src={user.avatarUrl} size={34} />
      </button>
      {open && (
        <div className="absolute right-0 z-[1100] mt-2 w-60 rounded-card border border-line bg-surface p-1.5 shadow-float">
          <div className="px-3 py-2">
            <p className="truncate text-sm font-medium">{user.fullName}</p>
            <p className="truncate text-xs text-ink-3">{user.email}</p>
          </div>
          <div className="my-1 h-px bg-line" />
          {user.role === 'citizen' && (
            <Link to="/me" onClick={() => setOpen(false)} className="block rounded-ctl px-3 py-2 text-sm hover:bg-canvas">
              My reports
            </Link>
          )}
          {isStaff(user) && (
            <Link to="/console" onClick={() => setOpen(false)} className="block rounded-ctl px-3 py-2 text-sm hover:bg-canvas">
              Ward console
            </Link>
          )}
          <button
            type="button"
            onClick={() => logout.mutate(undefined, { onSettled: () => nav('/') })}
            className="flex w-full items-center gap-2 rounded-ctl px-3 py-2 text-left text-sm text-ink-2 hover:bg-canvas"
          >
            <LogOut className="size-4" aria-hidden /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

export function CitizenShell() {
  useLiveUpdates();
  const { user } = useMe();
  const { pathname } = useLocation();
  const onHome = pathname === '/';
  const showFab = user?.role !== 'engineer' && user?.role !== 'officer' && user?.role !== 'admin' && pathname !== '/report';

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-[1000] border-b border-line bg-paper/95 backdrop-blur-sm">
        <div className={cx('mx-auto flex h-15 items-center gap-6 px-4 sm:px-6', !onHome && 'max-w-5xl')}>
          <Wordmark />
          <nav className="hidden items-center gap-1 text-sm sm:flex">
            <NavLink to="/" end className={({ isActive }) => cx('rounded-ctl px-3 py-1.5', isActive ? 'font-medium text-ink' : 'text-ink-2 hover:text-ink')}>
              Map
            </NavLink>
            {user?.role === 'citizen' && (
              <NavLink to="/me" className={({ isActive }) => cx('rounded-ctl px-3 py-1.5', isActive ? 'font-medium text-ink' : 'text-ink-2 hover:text-ink')}>
                My reports
              </NavLink>
            )}
            {isStaff(user) && (
              <Link to="/console" className="rounded-ctl px-3 py-1.5 text-ink-2 hover:text-ink">
                Ward console
              </Link>
            )}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            {showFab && (
              <span className="hidden sm:block">
                <Link to="/report" className={buttonClass('cta', 'md')}>
                  <Plus className="size-4" aria-hidden /> Report a problem
                </Link>
              </span>
            )}
            {user ? (
              <UserMenu />
            ) : (
              <Link to="/signin" className="text-sm font-medium text-teal hover:text-teal-ink">
                Sign in
              </Link>
            )}
          </div>
        </div>
      </header>
      <main className="flex flex-1 flex-col">
        <Outlet />
      </main>
      {showFab && (
        <Link
          to="/report"
          className="fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-[1000] inline-flex h-14 items-center gap-2 rounded-full bg-saffron px-5 text-[15px] font-semibold text-white shadow-float sm:hidden"
        >
          <Plus className="size-5" aria-hidden /> Report a problem
        </Link>
      )}
    </div>
  );
}

export function RouteError() {
  const err = useRouteError();
  const notFound = isRouteErrorResponse(err) && err.status === 404;
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col items-start justify-center gap-4 px-6">
      <Wordmark />
      <h1 className="headline text-3xl">{notFound ? 'This page does not exist.' : 'Something broke on our side.'}</h1>
      <p className="text-ink-2">
        {notFound ? 'The link may be old or mistyped.' : 'Reload the page. If it keeps happening, tell us what you were doing.'}
      </p>
      <Link to="/" className={buttonClass('secondary')}>
        Back to the map
      </Link>
    </div>
  );
}
