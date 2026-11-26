import { Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { timeAgo } from '@/lib/format';
import type { IssueSummary } from '@/lib/types';
import { cx, StatusText } from '@/ui';

export function IssueRow({
  issue,
  active,
  onHover,
}: {
  issue: IssueSummary;
  active?: boolean;
  onHover?: (n: number | null) => void;
}) {
  return (
    <Link
      to={`/i/${issue.number}`}
      onMouseEnter={() => onHover?.(issue.number)}
      onMouseLeave={() => onHover?.(null)}
      onFocus={() => onHover?.(issue.number)}
      className={cx(
        'group flex gap-3.5 px-4 py-3.5 transition-colors sm:px-5',
        active ? 'bg-teal-wash/60' : 'hover:bg-surface',
      )}
    >
      <div className="size-[72px] shrink-0 overflow-hidden rounded-card bg-line">
        {issue.coverPhotoUrl && (
          <img src={issue.coverPhotoUrl} alt="" loading="lazy" className="size-full object-cover" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-[15px] leading-snug font-medium text-ink group-hover:text-teal-ink">
          {issue.title}
        </p>
        <p className="mt-0.5 truncate text-[13px] text-ink-3">
          {issue.address ?? issue.categoryLabel}
        </p>
        <div className="mt-1.5 flex items-center gap-3 text-xs">
          <StatusText status={issue.status} />
          {issue.reportCount > 1 && (
            <span className="inline-flex items-center gap-1 text-ink-2">
              <Users className="size-3.5" aria-hidden /> {issue.reportCount}
            </span>
          )}
          <span className="text-ink-3">{timeAgo(issue.createdAt)}</span>
        </div>
      </div>
    </Link>
  );
}
