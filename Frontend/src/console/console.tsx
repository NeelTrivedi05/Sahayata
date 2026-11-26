import { useQuery } from '@tanstack/react-query';
import { BarChart3, ExternalLink, ListChecks, LogOut, ShieldAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, NavLink, Route, Routes, useNavigate } from 'react-router-dom';
import { api } from '@/lib/api';
import { useLiveUpdates } from '@/lib/live';
import { isManager, useLogout, useMe } from '@/lib/session';
import { Avatar, cx } from '@/ui';
import { DashboardPage } from './dashboard';
import { QueuePage } from './queue';
import { ReviewPage } from './review';

function NavItem({ to, icon, children, count }: { to: string; icon: ReactNode; children: ReactNode; count?: number }) {
  return (
    <NavLink
      to={to}
      end
      className={({ isActive }) =>
        cx(
          'flex h-9 items-center gap-2.5 rounded-ctl px-2.5 text-[13px] transition-colors',
          isActive ? 'bg-surface font-medium text-ink shadow-[0_0_0_1px_var(--color-line)]' : 'text-ink-2 hover:bg-ink/5 hover:text-ink',
        )
      }
    >
      <span className="text-ink-3" aria-hidden>
        {icon}
      </span>
      <span className="flex-1">{children}</span>
      {count !== undefined && count > 0 && <span className="tnum text-xs font-semibold text-st-open">{count}</span>}
    </NavLink>
  );
}

export default function Console() {
  useLiveUpdates();
  const { user } = useMe();
  const logout = useLogout();
  const nav = useNavigate();
  const manager = isManager(user);
  const review = useQuery({ queryKey: ['review'], queryFn: api.review, enabled: manager, refetchInterval: 60_000 });
  if (!user) return null;

  return (
    <div className="flex min-h-dvh flex-col bg-canvas text-[13px] md:flex-row">
      <aside className="flex shrink-0 flex-col border-line md:sticky md:top-0 md:h-dvh md:w-56 md:border-r">
        <div className="flex h-14 items-center gap-2 px-4">
          <img src="/sahayata-logo.jpg" alt="" className="size-7 rounded-[6px] object-cover object-[50%_30%]" />
          <div className="leading-tight">
            <p className="text-sm font-semibold text-teal">Sahayata</p>
            <p className="text-[11px] text-ink-3">{user.wardCode ? `Ward ${user.wardCode}` : 'All wards'}</p>
          </div>
        </div>
        <nav className="no-scrollbar flex gap-1 overflow-x-auto px-2 pb-2 md:flex-col md:overflow-visible md:pb-0" aria-label="Console">
          <NavItem to="/console" icon={<ListChecks className="size-4" />}>
            {user.role === 'engineer' ? 'My work' : 'Queue'}
          </NavItem>
          {manager && (
            <NavItem to="/console/review" icon={<ShieldAlert className="size-4" />} count={review.data?.length}>
              Held reports
            </NavItem>
          )}
          <NavItem to="/console/dashboard" icon={<BarChart3 className="size-4" />}>
            Performance
          </NavItem>
        </nav>
        <div className="mt-auto hidden border-t border-line p-3 md:block">
          <Link to="/" className="flex h-8 items-center gap-2 rounded-ctl px-2 text-ink-2 hover:bg-ink/5 hover:text-ink">
            <ExternalLink className="size-3.5" aria-hidden /> Public map
          </Link>
          <div className="mt-2 flex items-center gap-2.5 px-2">
            <Avatar name={user.fullName} src={user.avatarUrl} size={28} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{user.fullName}</p>
              <p className="text-[11px] text-ink-3 capitalize">{user.role}</p>
            </div>
            <button
              type="button"
              aria-label="Sign out"
              title="Sign out"
              onClick={() => logout.mutate(undefined, { onSettled: () => nav('/') })}
              className="flex size-7 items-center justify-center rounded-ctl text-ink-3 hover:bg-ink/5 hover:text-ink"
            >
              <LogOut className="size-3.5" />
            </button>
          </div>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <Routes>
          <Route index element={<QueuePage />} />
          <Route path="review" element={manager ? <ReviewPage /> : <QueuePage />} />
          <Route path="dashboard" element={<DashboardPage />} />
        </Routes>
      </div>
    </div>
  );
}
