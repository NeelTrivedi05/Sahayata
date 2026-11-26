import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Link2, MapPin, Share2, ShieldCheck, Users } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BeforeAfter, ProgressRail, Timeline } from '@/features/issues/parts';
import { PriorityExplainer } from '@/features/issues/PriorityExplainer';
import { IssueMap } from '@/features/map/IssueMap';
import { api, ApiError } from '@/lib/api';
import { duration, EVIDENCE_FLAG_LABEL, hoursUntil, timeAgo } from '@/lib/format';
import { isStaff, useMe } from '@/lib/session';
import type { IssueDetail } from '@/lib/types';
import { Button, buttonClass, Empty, FieldError, Notice, Spinner, StatusText, Textarea, useToast } from '@/ui';

export function IssuePage() {
  const number = Number(useParams().number);
  const q = useQuery({ queryKey: ['issue', number], queryFn: () => api.issue(number), enabled: Number.isFinite(number) });

  if (q.isPending) return <Spinner />;
  if (q.isError) {
    const notFound = q.error instanceof ApiError && q.error.status === 404;
    return (
      <Empty title={notFound ? 'This issue does not exist' : 'Couldn’t load this issue'}>
        {notFound ? 'It may have been removed, or the link is mistyped.' : q.error.message}
      </Empty>
    );
  }
  return <IssueView issue={q.data} />;
}

function IssueView({ issue }: { issue: IssueDetail }) {
  const { user } = useMe();
  const firstReport = issue.reports[0];
  const lastEvidence = issue.evidence.at(-1);
  const showCompare = firstReport && lastEvidence && (issue.status === 'resolved' || issue.status === 'verified');
  const [photo, setPhoto] = useState(0);
  const active = !['verified', 'rejected'].includes(issue.status);
  const dueIn = hoursUntil(issue.slaDueAt);

  return (
    <article className="mx-auto w-full max-w-5xl px-4 pt-6 pb-28 sm:px-6 lg:pt-10">
      <p className="text-[13px] text-ink-3">
        <span className="tnum">{issue.publicId}</span> · {issue.categoryLabel}
        {issue.ward && <> · Ward {issue.ward.code}</>}
      </p>
      <h1 className="headline mt-2 max-w-3xl text-[30px] text-ink sm:text-[40px]">{issue.title}</h1>
      <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-2">
        {issue.address && (
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="size-4 text-ink-3" aria-hidden /> {issue.address}
          </span>
        )}
        <span className="inline-flex items-center gap-1.5">
          <Users className="size-4 text-ink-3" aria-hidden />
          {issue.reportCount === 1 ? 'Reported by 1 citizen' : `Reported by ${issue.reportCount} citizens`}
        </span>
        <span>{timeAgo(issue.createdAt)}</span>
      </p>

      <div className="mt-8 grid gap-10 lg:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-8">
          {showCompare ? (
            <figure>
              <BeforeAfter before={firstReport.photoUrl} after={lastEvidence.photoUrl} />
              <figcaption className="mt-2 text-[13px] text-ink-3">Drag to compare the reported photo with the repair photo.</figcaption>
            </figure>
          ) : (
            issue.reports.length > 0 && (
              <figure>
                <img
                  src={issue.reports[photo]?.photoUrl}
                  alt={`Photo of: ${issue.title}`}
                  className="max-h-[70vh] w-full rounded-sheet bg-line object-cover"
                />
                {issue.reports.length > 1 && (
                  <div className="mt-2 flex gap-2 overflow-x-auto">
                    {issue.reports.map((r, i) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setPhoto(i)}
                        aria-label={`Photo ${i + 1}`}
                        aria-current={photo === i}
                        className={`size-16 shrink-0 overflow-hidden rounded-ctl border-2 ${photo === i ? 'border-teal' : 'border-transparent opacity-70 hover:opacity-100'}`}
                      >
                        <img src={r.photoUrl} alt="" className="size-full object-cover" />
                      </button>
                    ))}
                  </div>
                )}
              </figure>
            )
          )}

          <CitizenActions issue={issue} />

          {lastEvidence && <RepairChecks issue={issue} />}

          {issue.reports.some((r) => r.description) && (
            <section>
              <h2 className="text-[13px] font-medium text-ink-3">What citizens said</h2>
              <ul className="mt-3 space-y-3">
                {issue.reports
                  .filter((r) => r.description)
                  .map((r) => (
                    <li key={r.id} className="border-l-2 border-line pl-4 text-[15px] leading-relaxed text-ink">
                      {r.description}
                      <span className="mt-1 block text-xs text-ink-3">
                        {r.isMine ? 'You' : 'A citizen'}, {timeAgo(r.createdAt)}
                      </span>
                    </li>
                  ))}
              </ul>
            </section>
          )}

          <section>
            <h2 className="mb-4 text-[13px] font-medium text-ink-3">History</h2>
            <Timeline events={issue.events} />
          </section>
        </div>

        <aside className="space-y-6 lg:sticky lg:top-24 lg:self-start">
          <div className="rounded-card border border-line bg-surface p-5">
            <StatusText status={issue.status} className="text-[15px]" />
            <div className="mt-4">
              <ProgressRail status={issue.status} />
            </div>
            <dl className="mt-5 space-y-2.5 text-[13px]">
              <Row k="Handled by">{issue.department}</Row>
              {issue.assignee && <Row k="Engineer">{issue.assignee.name}</Row>}
              {active && !issue.resolvedAt && (
                <Row k="Target">
                  <span className={dueIn < 0 ? 'font-medium text-danger' : undefined}>
                    {dueIn < 0 ? `${duration(-dueIn)} overdue` : `due in ${duration(dueIn)}`}
                  </span>
                </Row>
              )}
            </dl>
            <ShareButton issue={issue} />
            {isStaff(user) && (
              <Link to={`/console?issue=${issue.number}`} className={buttonClass('secondary', 'sm', 'mt-2 w-full')}>
                Open in ward console
              </Link>
            )}
          </div>

          {active && (
            <div className="rounded-card border border-line bg-surface p-5">
              <PriorityExplainer issue={issue} />
            </div>
          )}

          <IssueMap className="h-56 rounded-card border border-line" issues={[issue]} selected={issue.number} center={[issue.lat, issue.lon]} zoom={16} />
        </aside>
      </div>
    </article>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-ink-3">{k}</dt>
      <dd className="text-right text-ink">{children}</dd>
    </div>
  );
}

function ShareButton({ issue }: { issue: IssueDetail }) {
  const toast = useToast();
  const url = `${location.origin}/i/${issue.number}`;
  const share = async () => {
    const text =
      issue.status === 'verified'
        ? `Fixed: ${issue.title}. Reported on Sahayata and confirmed by citizens.`
        : `${issue.title}. ${issue.reportCount} citizens have reported this. Add yours on Sahayata.`;
    if (navigator.share) {
      try {
        await navigator.share({ title: issue.title, text, url });
      } catch {
        /* user cancelled */
      }
      return;
    }
    await navigator.clipboard.writeText(url);
    toast('Link copied');
  };
  return (
    <Button variant="secondary" size="sm" className="mt-5 w-full" onClick={share} icon={typeof navigator.share === 'function' ? <Share2 className="size-4" aria-hidden /> : <Link2 className="size-4" aria-hidden />}>
      Share this issue
    </Button>
  );
}

function CitizenActions({ issue }: { issue: IssueDetail }) {
  const { user } = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const [disputing, setDisputing] = useState(false);
  const [note, setNote] = useState('');
  const act = useMutation({
    mutationFn: (v: { action: 'confirm' | 'dispute'; note?: string }) => api.act(issue.number, v.action, { note: v.note }),
    onSuccess: (d, v) => {
      qc.setQueryData(['issue', issue.number], d);
      void qc.invalidateQueries({ queryKey: ['me'] });
      toast(v.action === 'confirm' ? 'Thanks. Marked as fixed.' : 'Reopened. The ward has been told it is still broken.');
      setDisputing(false);
    },
  });

  const canVerify = issue.allowedActions.includes('confirm');
  const active = !['verified', 'rejected'].includes(issue.status);

  if (canVerify) {
    return (
      <section className="rounded-card border border-st-resolved/25 bg-st-resolved/5 p-5">
        <h2 className="text-[17px] font-semibold text-ink">The ward says this is fixed. Is it?</h2>
        <p className="mt-1 text-sm text-ink-2">
          You reported this, so your answer closes it or sends it back. If you don’t answer, it closes automatically
          after a few days unless the repair photo failed a check.
        </p>
        {disputing ? (
          <div className="mt-4">
            <Textarea
              autoFocus
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="What is still wrong? e.g. The pothole was filled but has sunk again."
              aria-label="What is still wrong"
            />
            <FieldError>{act.error?.message}</FieldError>
            <div className="mt-3 flex gap-2">
              <Button variant="danger" loading={act.isPending} disabled={note.trim().length < 5} onClick={() => act.mutate({ action: 'dispute', note })}>
                Send back to the ward
              </Button>
              <Button variant="ghost" onClick={() => setDisputing(false)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <div className="mt-4 flex flex-wrap gap-2">
            <Button loading={act.isPending} icon={<Check className="size-4" aria-hidden />} onClick={() => act.mutate({ action: 'confirm' })}>
              Yes, it’s fixed
            </Button>
            <Button variant="secondary" onClick={() => setDisputing(true)}>
              No, still broken
            </Button>
          </div>
        )}
      </section>
    );
  }

  if (active && !issue.isReporter && user?.role !== 'engineer' && user?.role !== 'officer' && user?.role !== 'admin') {
    return (
      <section className="flex flex-col gap-4 rounded-card border border-line bg-surface p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-[17px] font-semibold text-ink">Seeing this too?</h2>
          <p className="mt-1 text-sm text-ink-2">Add your photo. Every separate report moves it up the ward’s queue.</p>
        </div>
        <Link to={`/report?attach=${issue.number}`} className={buttonClass('cta', 'md')}>
          Add my report
        </Link>
      </section>
    );
  }

  if (issue.isReporter && active) {
    return (
      <Notice>
        You reported this. We’ll show every update here, and you’ll be asked to confirm the repair once the ward marks it
        fixed.
      </Notice>
    );
  }
  return null;
}

function RepairChecks({ issue }: { issue: IssueDetail }) {
  const ev = issue.evidence.at(-1);
  if (!ev) return null;
  const concerns = ev.flags.filter((f) => f !== 'vision_unavailable');
  return (
    <section className="rounded-card border border-line bg-surface p-5">
      <h2 className="flex items-center gap-2 text-[15px] font-semibold">
        <ShieldCheck className="size-4 text-teal" aria-hidden /> Checks on the repair photo
      </h2>
      <ul className="mt-3 space-y-1.5 text-sm text-ink-2">
        <li>Taken within 100 m of the reported spot</li>
        <li>Different from the citizen’s original photo</li>
        <li>Not used to close any other issue</li>
        {ev.visionVerdict && (
          <li>
            Image check: {ev.visionVerdict === 'fixed' ? 'looks repaired' : ev.visionVerdict === 'not_fixed' ? 'problem may still be visible' : 'unclear'}
          </li>
        )}
      </ul>
      {concerns.length > 0 && (
        <div className="mt-3">
          <Notice tone="warn">
            Flagged for a closer look: {concerns.map((f) => EVIDENCE_FLAG_LABEL[f] ?? f).join('; ')}.
          </Notice>
        </div>
      )}
      {ev.note && <p className="mt-3 text-sm text-ink">Engineer’s note: “{ev.note}”</p>}
    </section>
  );
}
