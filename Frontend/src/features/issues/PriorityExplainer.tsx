import { distance } from '@/lib/format';
import type { IssueSummary } from '@/lib/types';
import { priorityColor } from '@/ui';

/** Shows each part of the score, so anyone can see why an issue is ahead in the queue. */
export function PriorityExplainer({ issue }: { issue: IssueSummary }) {
  const b = issue.priorityBreakdown;
  const site = issue.nearestSite;
  const rows: { label: string; detail: string; value: number; max: number }[] = [
    { label: 'Type of problem', detail: issue.categoryLabel, value: b.severity ?? 0, max: 40 },
    {
      label: 'People affected',
      detail: issue.reportCount === 1 ? '1 report' : `${issue.reportCount} separate reports`,
      value: b.crowd ?? 0,
      max: 20,
    },
    {
      label: 'Near a school or hospital',
      detail: site ? `${distance(site.distanceM)} from ${site.name}` : 'None within 500 m',
      value: b.proximity ?? 0,
      max: 20,
    },
    {
      label: 'Waiting time',
      detail:
        (b.overdue_hours ?? 0) > 0 ? `${Math.round(b.overdue_hours ?? 0)} h past target` : 'Within target time',
      value: b.age ?? 0,
      max: 25,
    },
  ];
  if ((b.reopens ?? 0) > 0) rows.push({ label: 'Reopened', detail: `${issue.reopenCount}×`, value: b.reopens ?? 0, max: 10 });
  if ((b.escalation ?? 0) > 0) rows.push({ label: 'Escalated by ward officer', detail: '', value: b.escalation ?? 0, max: 5 });

  return (
    <div>
      <div className="flex items-baseline justify-between">
        <h3 className="text-[13px] font-medium text-ink">Priority</h3>
        <p className="tnum text-2xl font-semibold" style={{ color: priorityColor(issue.priority) }}>
          {issue.priority}
          <span className="text-sm font-normal text-ink-3"> / 100</span>
        </p>
      </div>
      <dl className="mt-3 space-y-3">
        {rows.map((r) => (
          <div key={r.label}>
            <div className="flex items-baseline justify-between gap-3 text-[13px]">
              <dt className="text-ink-2">{r.label}</dt>
              <dd className="tnum font-medium text-ink">+{r.value}</dd>
            </div>
            <div className="mt-1 h-1 overflow-hidden rounded-full bg-line" aria-hidden>
              <div className="h-full rounded-full bg-ink-2" style={{ width: `${(r.value / r.max) * 100}%` }} />
            </div>
            {r.detail && <p className="mt-1 text-xs text-ink-3">{r.detail}</p>}
          </div>
        ))}
      </dl>
    </div>
  );
}
