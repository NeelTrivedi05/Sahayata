import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Map as MapIcon, Rows3 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { IssueMap } from '@/features/map/IssueMap';
import { api } from '@/lib/api';
import { duration, hoursUntil, timeAgo } from '@/lib/format';
import { useMe } from '@/lib/session';
import type { IssueSummary } from '@/lib/types';
import { cx, Empty, PriorityBar, Spinner, StatusText } from '@/ui';
import { IssuePanel } from './issue-panel';

type Lane = 'action' | 'working' | 'check' | 'all';
const LANES: { key: Lane; label: string; status: string[] }[] = [
  { key: 'action', label: 'Needs action', status: ['open', 'reopened'] },
  { key: 'working', label: 'With engineer', status: ['assigned', 'in_progress'] },
  { key: 'check', label: 'Awaiting check', status: ['resolved'] },
  { key: 'all', label: 'All active', status: ['open', 'reopened', 'assigned', 'in_progress', 'resolved'] },
];

export function QueuePage() {
  const { user } = useMe();
  const engineer = user?.role === 'engineer';
  const [params, setParams] = useSearchParams();
  const selected = params.get('issue') ? Number(params.get('issue')) : null;
  const [lane, setLane] = useState<Lane>(engineer ? 'all' : 'action');
  const [category, setCategory] = useState('');
  const [ward, setWard] = useState(user?.wardCode ?? '');
  const [layout, setLayout] = useState<'table' | 'map'>('table');

  const meta = useQuery({ queryKey: ['meta'], queryFn: api.meta, staleTime: Infinity });
  const laneDef = LANES.find((l) => l.key === lane)!;
  const q = useQuery({
    queryKey: ['issues', 'queue', lane, category, ward, engineer],
    queryFn: () =>
      api.issues({
        status: laneDef.status,
        category: category ? [category] : undefined,
        ward: engineer ? undefined : ward || undefined,
        scope: engineer ? 'assigned' : 'all',
        sort: 'priority',
        limit: 300,
      }),
    placeholderData: keepPreviousData,
  });
  const items = useMemo(() => q.data?.items ?? [], [q.data]);

  const select = (n: number | null) => {
    const next = new URLSearchParams(params);
    if (n === null) next.delete('issue');
    else next.set('issue', String(n));
    setParams(next, { replace: true });
  };

  // Keyboard: j/k (or arrows) move through the queue, Esc closes the panel.
  const itemsRef = useRef(items);
  itemsRef.current = items;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, dialog, [contenteditable]')) return;
      const list = itemsRef.current;
      const i = list.findIndex((x) => x.number === selected);
      if (e.key === 'j' || e.key === 'ArrowDown') {
        const n = list[Math.min(list.length - 1, i + 1)];
        if (n) select(n.number);
        e.preventDefault();
      } else if (e.key === 'k' || e.key === 'ArrowUp') {
        const n = list[Math.max(0, i - 1)];
        if (n) select(n.number);
        e.preventDefault();
      } else if (e.key === 'Escape') {
        select(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    document.querySelector(`[data-row="${selected}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  return (
    <div className="flex h-full min-h-[calc(100dvh-6rem)] md:h-dvh">
      <div className={cx('flex min-w-0 flex-1 flex-col', selected !== null && 'hidden xl:flex')}>
        <header className="border-b border-line bg-canvas px-5 pt-4">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[17px] font-semibold">{engineer ? 'My work orders' : 'Queue'}</h1>
            <span className="tnum text-ink-3">{q.data?.total ?? '–'}</span>
            <div className="ml-auto flex items-center gap-2">
              {!engineer && (
                <Select value={ward} onChange={setWard} label="Ward">
                  <option value="">All wards</option>
                  {meta.data?.wards.map((w) => (
                    <option key={w.code} value={w.code}>
                      {w.code} · {w.name}
                    </option>
                  ))}
                </Select>
              )}
              <Select value={category} onChange={setCategory} label="Type">
                <option value="">All types</option>
                {meta.data?.categories.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </Select>
              <div className="flex rounded-ctl border border-line-strong bg-surface p-0.5">
                {(['table', 'map'] as const).map((l) => (
                  <button
                    key={l}
                    type="button"
                    aria-pressed={layout === l}
                    aria-label={l === 'table' ? 'Table view' : 'Map view'}
                    onClick={() => setLayout(l)}
                    className={cx('flex size-7 items-center justify-center rounded-[4px]', layout === l ? 'bg-ink text-white' : 'text-ink-3 hover:text-ink')}
                  >
                    {l === 'table' ? <Rows3 className="size-3.5" /> : <MapIcon className="size-3.5" />}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="no-scrollbar mt-3 flex gap-5 overflow-x-auto" role="tablist">
            {LANES.map((l) => (
              <button
                key={l.key}
                role="tab"
                aria-selected={lane === l.key}
                onClick={() => setLane(l.key)}
                className={cx(
                  '-mb-px shrink-0 border-b-2 pb-2.5 font-medium transition-colors',
                  lane === l.key ? 'border-teal text-ink' : 'border-transparent text-ink-3 hover:text-ink-2',
                )}
              >
                {l.label}
              </button>
            ))}
          </div>
        </header>

        {q.isPending ? (
          <Spinner />
        ) : items.length === 0 ? (
          <Empty title="Nothing here">
            {engineer ? 'No work orders are assigned to you right now.' : 'No issues match these filters.'}
          </Empty>
        ) : layout === 'map' ? (
          <IssueMap className="min-h-96 flex-1" issues={items} selected={selected} onSelect={select} center={items[0] ? [items[0].lat, items[0].lon] : undefined} zoom={14} />
        ) : (
          <div className="flex-1 overflow-auto">
            <table className="w-full border-separate border-spacing-0 text-left">
              <thead className="sticky top-0 z-10 bg-canvas text-[11px] font-medium tracking-wide text-ink-3 uppercase">
                <tr>
                  <Th className="pl-5">Priority</Th>
                  <Th>Issue</Th>
                  <Th className="hidden lg:table-cell">Target</Th>
                  <Th className="hidden md:table-cell">Reports</Th>
                  <Th>Status</Th>
                  <Th className="hidden lg:table-cell pr-5">Engineer</Th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <Row key={i.number} issue={i} selected={i.number === selected} onSelect={() => select(i.number)} />
                ))}
              </tbody>
            </table>
            <p className="px-5 py-3 text-xs text-ink-3">j / k to move · Esc to close</p>
          </div>
        )}
      </div>

      {selected !== null && (
        <aside className="w-full shrink-0 border-l border-line bg-surface xl:w-[460px]">
          <IssuePanel number={selected} onClose={() => select(null)} />
        </aside>
      )}
    </div>
  );
}

function Th({ children, className }: { children: React.ReactNode; className?: string }) {
  return <th className={cx('border-b border-line px-3 py-2.5 font-medium', className)}>{children}</th>;
}

function Row({ issue, selected, onSelect }: { issue: IssueSummary; selected: boolean; onSelect: () => void }) {
  const due = hoursUntil(issue.slaDueAt);
  const td = 'border-b border-line px-3 py-2.5 align-middle';
  return (
    <tr
      data-row={issue.number}
      onClick={onSelect}
      aria-selected={selected}
      className={cx('cursor-pointer transition-colors', selected ? 'bg-teal-wash' : 'bg-surface hover:bg-paper')}
    >
      <td className={cx(td, 'pl-5')}>
        <PriorityBar score={issue.priority} width={44} />
      </td>
      <td className={cx(td, 'max-w-0 w-full')}>
        <button type="button" onClick={onSelect} className="block w-full min-w-0 text-left focus-visible:outline-offset-4">
          <span className="flex items-baseline gap-2">
            <span className="tnum shrink-0 text-xs text-ink-3">{issue.publicId}</span>
            <span className="truncate font-medium text-ink">{issue.title}</span>
            {issue.escalated && <span className="shrink-0 text-xs font-medium text-danger">Escalated</span>}
          </span>
          <span className="mt-0.5 block truncate text-xs text-ink-3">
            {issue.categoryLabel}
            {issue.address && <> · {issue.address}</>}
            {issue.nearestSite && issue.nearestSite.distanceM < 250 && <> · near {issue.nearestSite.name}</>}
          </span>
        </button>
      </td>
      <td className={cx(td, 'tnum hidden whitespace-nowrap lg:table-cell')}>
        {issue.status === 'resolved' ? (
          <span className="text-ink-3">{timeAgo(issue.resolvedAt ?? issue.updatedAt)}</span>
        ) : due < 0 ? (
          <span className="font-medium text-danger">{duration(-due)} late</span>
        ) : (
          <span className="text-ink-2">{duration(due)} left</span>
        )}
      </td>
      <td className={cx(td, 'tnum hidden text-ink-2 md:table-cell')}>{issue.reportCount}</td>
      <td className={cx(td, 'whitespace-nowrap')}>
        <StatusText status={issue.status} className="text-xs" />
      </td>
      <td className={cx(td, 'hidden truncate pr-5 text-ink-2 lg:table-cell')}>{issue.assignee?.name ?? <span className="text-ink-3">—</span>}</td>
    </tr>
  );
}

function Select({ value, onChange, label, children }: { value: string; onChange: (v: string) => void; label: string; children: React.ReactNode }) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-8 max-w-44 rounded-ctl border border-line-strong bg-surface px-2 text-[13px] text-ink focus:border-teal focus:outline-none"
    >
      {children}
    </select>
  );
}
