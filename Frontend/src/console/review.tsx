import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '@/lib/api';
import { timeAgo } from '@/lib/format';
import type { ReviewItem } from '@/lib/types';
import { Button, Empty, FieldError, Spinner, useToast } from '@/ui';

export function ReviewPage() {
  const q = useQuery({ queryKey: ['review'], queryFn: api.review });
  return (
    <div className="mx-auto max-w-4xl px-5 py-6">
      <h1 className="text-[17px] font-semibold">Held reports</h1>
      <p className="mt-1 max-w-2xl text-ink-2">
        These reports tripped the spam checks, so they are hidden from the public map and do not count toward priority.
        Approve the genuine ones; close the rest as spam.
      </p>
      <div className="mt-6">
        {q.isPending ? (
          <Spinner />
        ) : !q.data?.length ? (
          <div className="rounded-card border border-line bg-surface">
            <Empty title="Nothing held">New reports that look suspicious will appear here.</Empty>
          </div>
        ) : (
          <ul className="space-y-3">
            {q.data.map((item) => (
              <ReviewCard key={item.reportId} item={item} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function ReviewCard({ item }: { item: ReviewItem }) {
  const qc = useQueryClient();
  const toast = useToast();
  const done = () => {
    void qc.invalidateQueries({ queryKey: ['review'] });
    void qc.invalidateQueries({ queryKey: ['issues'] });
  };
  const approve = useMutation({
    mutationFn: () => api.approveReview(item.reportId),
    onSuccess: () => {
      toast('Approved. The report now counts.');
      done();
    },
  });
  const reject = useMutation({
    mutationFn: () => api.act(item.issue.number, 'reject', { reason: 'spam' }),
    onSuccess: () => {
      toast('Closed as spam.');
      done();
    },
  });
  // A held report on an issue others also reported cannot close that issue; it only stays held.
  const soleReport = item.issue.underReview;

  return (
    <li className="flex gap-4 rounded-card border border-line bg-surface p-4">
      {item.issue.coverPhotoUrl && (
        <img src={item.issue.coverPhotoUrl} alt="" className="size-24 shrink-0 rounded-ctl bg-line object-cover" />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <Link to={`/console?issue=${item.issue.number}`} className="text-[15px] font-medium hover:text-teal">
            {item.issue.title}
          </Link>
          <span className="text-xs text-ink-3">{timeAgo(item.createdAt)}</span>
        </div>
        <p className="mt-0.5 text-xs text-ink-3">
          {item.issue.publicId} · {item.issue.categoryLabel}
          {item.issue.address && <> · {item.issue.address}</>}
        </p>
        <p className="mt-2 text-[13px]">
          <span className="font-medium">{item.reporterName}</span>
          <span className="text-ink-3"> · trust {item.reporterTrust}/100 · spam score {item.spamScore}</span>
        </p>
        <ul className="mt-1.5 space-y-0.5 text-[13px] text-st-reopened">
          {item.flags.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
        <div className="mt-3 flex gap-2">
          <Button size="sm" loading={approve.isPending} onClick={() => approve.mutate()}>
            Approve
          </Button>
          {soleReport && (
            <Button size="sm" variant="danger" loading={reject.isPending} onClick={() => reject.mutate()}>
              Close as spam
            </Button>
          )}
        </div>
        <FieldError>{approve.error?.message ?? reject.error?.message}</FieldError>
      </div>
    </li>
  );
}
