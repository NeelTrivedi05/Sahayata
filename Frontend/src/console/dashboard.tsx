import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/session';
import type { Stats } from '@/lib/types';
import { cx, Spinner } from '@/ui';

// Four lanes, validated for colour-vision separation (see docs/DESIGN.md); always shown
// with direct labels and 2px gaps, so colour is never the only cue.
const LANES = [
  { key: 'action', label: 'Needs action', color: '#b45309', statuses: ['open', 'reopened'] },
  { key: 'working', label: 'With engineer', color: '#1d4ed8', statuses: ['assigned', 'in_progress'] },
  { key: 'check', label: 'Awaiting check', color: '#a21caf', statuses: ['resolved'] },
] as const;

export function DashboardPage() {
  const { user } = useMe();
  const [ward, setWard] = useState(user?.wardCode ?? '');
  const meta = useQuery({ queryKey: ['meta'], queryFn: api.meta, staleTime: Infinity });
  const q = useQuery({ queryKey: ['stats', ward], queryFn: () => api.stats(ward || undefined) });

  return (
    <div className="mx-auto max-w-6xl px-5 py-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[17px] font-semibold">Performance</h1>
        <select
          aria-label="Ward"
          value={ward}
          onChange={(e) => setWard(e.target.value)}
          className="ml-auto h-8 rounded-ctl border border-line-strong bg-surface px-2 text-[13px] focus:border-teal focus:outline-none"
        >
          <option value="">All wards</option>
          {meta.data?.wards.map((w) => (
            <option key={w.code} value={w.code}>
              {w.code} · {w.name}
            </option>
          ))}
        </select>
      </div>
      {q.isPending ? <Spinner /> : q.data ? <Body s={q.data} labels={meta.data?.categories} /> : null}
    </div>
  );
}

function Body({ s, labels }: { s: Stats; labels?: { value: string; label: string }[] }) {
  const lanes = LANES.map((l) => ({ ...l, value: l.statuses.reduce((n, st) => n + (s.byStatus[st] ?? 0), 0) }));
  const lanesTotal = lanes.reduce((n, l) => n + l.value, 0);
  const categories = Object.entries(s.byCategory)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1]);
  const catMax = Math.max(1, ...categories.map(([, n]) => n));
  const label = (v: string) => labels?.find((c) => c.value === v)?.label ?? v;
  const wards = [...s.wards].filter((w) => w.active > 0).sort((a, b) => b.overdue - a.overdue || b.active - a.active);

  return (
    <div className="mt-5 space-y-5">
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-card border border-line bg-line lg:grid-cols-4">
        <Tile label="Open issues" value={String(s.active)} />
        <Tile label="Past target" value={String(s.overdue)} tone={s.overdue > 0 ? 'bad' : undefined} />
        <Tile
          label="Median time to fix · 30 days"
          value={s.medianResolutionHours30d === null ? '—' : s.medianResolutionHours30d < 48 ? `${Math.round(s.medianResolutionHours30d)} h` : `${(s.medianResolutionHours30d / 24).toFixed(1)} d`}
        />
        <Tile
          label="Fixed first time · 30 days"
          value={s.firstTimeFixRate30d === null ? '—' : `${Math.round(s.firstTimeFixRate30d * 100)}%`}
          note={s.verified30d ? `of ${s.verified30d} confirmed` : undefined}
        />
      </div>

      <section className="rounded-card border border-line bg-surface p-5">
        <h2 className="font-medium">Where open issues are</h2>
        {lanesTotal === 0 ? (
          <p className="mt-3 text-ink-3">No open issues.</p>
        ) : (
          <>
            <div className="mt-4 flex h-3 gap-[2px] overflow-hidden rounded-[4px]" role="img" aria-label={lanes.map((l) => `${l.label} ${l.value}`).join(', ')}>
              {lanes.filter((l) => l.value > 0).map((l) => (
                <div key={l.key} title={`${l.label}: ${l.value}`} style={{ flexGrow: l.value, background: l.color }} />
              ))}
            </div>
            <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-1">
              {lanes.map((l) => (
                <li key={l.key} className="flex items-center gap-2">
                  <span className="size-2.5 rounded-[2px]" style={{ background: l.color }} aria-hidden />
                  <span className="text-ink-2">{l.label}</span>
                  <span className="tnum font-medium">{l.value}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-card border border-line bg-surface p-5">
          <h2 className="font-medium">Open issues by type</h2>
          {categories.length === 0 ? (
            <p className="mt-3 text-ink-3">None.</p>
          ) : (
            <ul className="mt-4 space-y-2.5">
              {categories.map(([c, n]) => (
                <li key={c} className="grid grid-cols-[8.5rem_1fr_2rem] items-center gap-3" title={`${label(c)}: ${n}`}>
                  <span className="truncate text-ink-2">{label(c)}</span>
                  <span className="h-2 rounded-r-[4px] bg-teal" style={{ width: `${(n / catMax) * 100}%`, minWidth: 4 }} />
                  <span className="tnum text-right font-medium">{n}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {s.engineers && (
          <section className="rounded-card border border-line bg-surface p-5">
            <h2 className="font-medium">Engineer workload</h2>
            <table className="mt-3 w-full text-left">
              <thead className="text-[11px] tracking-wide text-ink-3 uppercase">
                <tr>
                  <th className="py-2 font-medium">Engineer</th>
                  <th className="py-2 text-right font-medium">Open</th>
                  <th className="py-2 text-right font-medium">Fixed · 30 d</th>
                </tr>
              </thead>
              <tbody className="tnum">
                {s.engineers.map((e) => (
                  <tr key={e.id} className="border-t border-line">
                    <td className="py-2">{e.name}</td>
                    <td className="py-2 text-right">{e.active}</td>
                    <td className="py-2 text-right">{e.resolved30d}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </div>

      {wards.length > 0 && (
        <section className="rounded-card border border-line bg-surface p-5">
          <h2 className="font-medium">Wards</h2>
          <table className="mt-3 w-full text-left">
            <thead className="text-[11px] tracking-wide text-ink-3 uppercase">
              <tr>
                <th className="py-2 font-medium">Ward</th>
                <th className="py-2 text-right font-medium">Open</th>
                <th className="py-2 text-right font-medium">Past target</th>
                <th className="hidden py-2 text-right font-medium sm:table-cell">Avg priority</th>
              </tr>
            </thead>
            <tbody className="tnum">
              {wards.map((w) => (
                <tr key={w.code} className="border-t border-line">
                  <td className="py-2">
                    <span className="font-medium">{w.code}</span> <span className="text-ink-3">{w.name}</span>
                  </td>
                  <td className="py-2 text-right">{w.active}</td>
                  <td className={cx('py-2 text-right', w.overdue > 0 && 'font-medium text-danger')}>{w.overdue}</td>
                  <td className="hidden py-2 text-right sm:table-cell">{w.avgPriority ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

function Tile({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: 'bad' }) {
  return (
    <div className="bg-surface px-5 py-4">
      <p className="text-xs text-ink-3">{label}</p>
      <p className={cx('tnum mt-1.5 text-[28px] leading-none font-semibold', tone === 'bad' ? 'text-danger' : 'text-ink')}>{value}</p>
      {note && <p className="mt-1.5 text-xs text-ink-3">{note}</p>}
    </div>
  );
}
