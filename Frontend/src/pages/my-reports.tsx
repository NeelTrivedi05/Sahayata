import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ProgressRail } from '@/features/issues/parts';
import { api } from '@/lib/api';
import { timeAgo } from '@/lib/format';
import { useMe } from '@/lib/session';
import type { IssueSummary } from '@/lib/types';
import { buttonClass, Empty, Spinner, StatusText } from '@/ui';

export default function MyReportsPage() {
  const { user } = useMe();
  const q = useQuery({ queryKey: ['issues', 'mine'], queryFn: () => api.issues({ scope: 'mine', sort: 'recent', limit: 200 }) });
  const items = q.data?.items ?? [];
  const needsYou = items.filter((i) => i.status === 'resolved');
  const open = items.filter((i) => !['resolved', 'verified', 'rejected'].includes(i.status));
  const closed = items.filter((i) => i.status === 'verified' || i.status === 'rejected');
  const fixed = items.filter((i) => i.status === 'verified').length;

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pt-8 pb-28 sm:px-6">
      <h1 className="headline text-[34px]">Your reports</h1>
      {user && items.length > 0 && (
        <p className="mt-2 text-ink-2">
          <span className="tnum font-medium text-ink">{items.length}</span> reported ·{' '}
          <span className="tnum font-medium text-ink">{fixed}</span> fixed and confirmed ·{' '}
          <span className="tnum font-medium text-ink">{user.karma}</span> civic points
        </p>
      )}

      {q.isPending ? (
        <Spinner />
      ) : items.length === 0 ? (
        <div className="mt-10 rounded-card border border-line bg-surface">
          <Empty title="Nothing reported yet">
            <p>When you report a problem, you can follow it here until it is fixed.</p>
            <Link to="/report" className={buttonClass('cta', 'md', 'mt-5')}>
              Report a problem
            </Link>
          </Empty>
        </div>
      ) : (
        <div className="mt-8 space-y-10">
          {needsYou.length > 0 && (
            <Group title="Waiting for you" note="The ward says these are fixed. Check and confirm.">
              {needsYou.map((i) => <Card key={i.number} issue={i} />)}
            </Group>
          )}
          {open.length > 0 && <Group title="In progress">{open.map((i) => <Card key={i.number} issue={i} />)}</Group>}
          {closed.length > 0 && <Group title="Closed">{closed.map((i) => <Card key={i.number} issue={i} />)}</Group>}
        </div>
      )}
    </div>
  );
}

function Group({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-[13px] font-medium text-ink-3">{title}</h2>
      {note && <p className="mt-0.5 text-sm text-ink-2">{note}</p>}
      <ul className="mt-3 space-y-3">{children}</ul>
    </section>
  );
}

function Card({ issue }: { issue: IssueSummary }) {
  return (
    <li>
      <Link to={`/i/${issue.number}`} className="flex gap-4 rounded-card border border-line bg-surface p-4 transition-colors hover:border-line-strong">
        <div className="size-20 shrink-0 overflow-hidden rounded-ctl bg-line">
          {issue.coverPhotoUrl && <img src={issue.coverPhotoUrl} alt="" loading="lazy" className="size-full object-cover" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <p className="text-[15px] leading-snug font-medium">{issue.title}</p>
            <span className="tnum shrink-0 text-xs text-ink-3">{timeAgo(issue.updatedAt)}</span>
          </div>
          <StatusText status={issue.status} className="mt-1 text-[13px]" />
          <div className="mt-3">
            <ProgressRail status={issue.status} />
          </div>
        </div>
      </Link>
    </li>
  );
}
