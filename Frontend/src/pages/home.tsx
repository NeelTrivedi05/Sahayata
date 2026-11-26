import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { IssueRow } from '@/features/issues/IssueRow';
import { IssueMap, type MapView } from '@/features/map/IssueMap';
import { api } from '@/lib/api';
import type { Category } from '@/lib/types';
import { cx, Empty, Spinner } from '@/ui';

type Show = 'active' | 'fixed';

const ACTIVE = ['open', 'assigned', 'in_progress', 'resolved', 'reopened'];

export function HomePage() {
  const nav = useNavigate();
  const [view, setView] = useState<MapView | null>(null);
  const [show, setShow] = useState<Show>('active');
  const [category, setCategory] = useState<Category | null>(null);
  const [hover, setHover] = useState<number | null>(null);

  const meta = useQuery({ queryKey: ['meta'], queryFn: api.meta, staleTime: Infinity });
  const stats = useQuery({ queryKey: ['stats', 'city'], queryFn: () => api.stats() });
  const issues = useQuery({
    queryKey: ['issues', 'map', view?.bbox, show, category],
    queryFn: () =>
      api.issues({
        bbox: view?.bbox,
        status: show === 'active' ? ACTIVE : ['verified'],
        category: category ? [category] : undefined,
        sort: show === 'active' ? 'priority' : 'recent',
        limit: 200,
      }),
    enabled: view !== null,
    placeholderData: keepPreviousData,
  });

  const items = useMemo(() => issues.data?.items ?? [], [issues.data]);
  const s = stats.data;

  return (
    <div className="grid min-w-0 flex-1 grid-cols-1 lg:h-[calc(100dvh-3.75rem)] lg:grid-cols-[minmax(380px,440px)_minmax(0,1fr)]">
      <section className="order-2 flex min-h-0 min-w-0 flex-col border-line lg:order-1 lg:border-r">
        <div className="px-4 pt-6 pb-4 sm:px-5">
          <h1 className="headline text-[28px] text-ink sm:text-[32px]">
            {show === 'active' ? 'What’s broken around here' : 'Fixed and confirmed'}
          </h1>
          {s && (
            <p className="mt-2 text-sm leading-relaxed text-ink-2">
              <span className="tnum font-medium text-ink">{s.active}</span> open across Mumbai
              {s.verified30d > 0 && (
                <>
                  {' · '}
                  <span className="tnum font-medium text-ink">{s.verified30d}</span> fixed and confirmed by
                  citizens in the last 30 days
                </>
              )}
              {s.medianResolutionHours30d !== null && (
                <>
                  {' · '}typical fix in{' '}
                  <span className="tnum font-medium text-ink">
                    {s.medianResolutionHours30d < 48
                      ? `${Math.round(s.medianResolutionHours30d)} hours`
                      : `${Math.round(s.medianResolutionHours30d / 24)} days`}
                  </span>
                </>
              )}
            </p>
          )}

          <div className="mt-5 flex items-center gap-5 border-b border-line text-sm" role="tablist">
            {(['active', 'fixed'] as const).map((k) => (
              <button
                key={k}
                role="tab"
                aria-selected={show === k}
                onClick={() => setShow(k)}
                className={cx(
                  '-mb-px border-b-2 pb-2.5 font-medium transition-colors',
                  show === k ? 'border-teal text-ink' : 'border-transparent text-ink-3 hover:text-ink-2',
                )}
              >
                {k === 'active' ? 'Needs fixing' : 'Fixed'}
              </button>
            ))}
          </div>

          <div className="no-scrollbar -mx-1 mt-3 flex gap-1.5 overflow-x-auto px-1 pb-1" aria-label="Filter by type">
            <FilterChip on={category === null} onClick={() => setCategory(null)}>
              All
            </FilterChip>
            {meta.data?.categories.map((c) => (
              <FilterChip key={c.value} on={category === c.value} onClick={() => setCategory(c.value)}>
                {c.label}
              </FilterChip>
            ))}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto border-t border-line">
          {issues.isPending ? (
            <Spinner />
          ) : issues.isError ? (
            <Empty title="Couldn’t load issues">{issues.error.message}</Empty>
          ) : items.length === 0 ? (
            <Empty title={show === 'active' ? 'Nothing reported in this area' : 'No confirmed fixes here yet'}>
              {show === 'active'
                ? 'Move the map, or be the first to report something here.'
                : 'Fixes appear here once a citizen confirms the repair.'}
            </Empty>
          ) : (
            <>
              <p className="px-4 pt-3 pb-1 text-xs text-ink-3 sm:px-5">
                {issues.data?.total === items.length
                  ? `${items.length} in this map view`
                  : `Top ${items.length} of ${issues.data?.total} in this map view`}
                {show === 'active' && ', most urgent first'}
              </p>
              <ul className="divide-y divide-line pb-24 lg:pb-4">
                {items.map((i) => (
                  <li key={i.number}>
                    <IssueRow issue={i} active={hover === i.number} onHover={setHover} />
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </section>

      <IssueMap
        className="order-1 h-[52dvh] lg:order-2 lg:h-auto"
        issues={items}
        selected={hover}
        onSelect={(n) => nav(`/i/${n}`)}
        onViewChange={setView}
        locateOnMount
        zoom={14}
      />
    </div>
  );
}

function FilterChip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cx(
        'h-8 shrink-0 rounded-ctl border px-3 text-[13px] transition-colors',
        on ? 'border-ink bg-ink text-white' : 'border-line-strong bg-surface text-ink-2 hover:border-ink-3 hover:text-ink',
      )}
    >
      {children}
    </button>
  );
}
