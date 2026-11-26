import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, Crosshair, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BeforeAfter, PhotoPicker, Timeline } from '@/features/issues/parts';
import { PriorityExplainer } from '@/features/issues/PriorityExplainer';
import { api } from '@/lib/api';
import { distance, duration, EVIDENCE_FLAG_LABEL, hoursUntil, REJECT_LABEL, timeAgo } from '@/lib/format';
import { currentPosition, LocationError } from '@/lib/geo';
import { isManager, useMe } from '@/lib/session';
import type { Action, IssueDetail, RejectReason } from '@/lib/types';
import { Button, Dialog, FieldError, Label, Notice, Spinner, StatusText, Textarea, useToast } from '@/ui';

export function IssuePanel({ number, onClose }: { number: number; onClose: () => void }) {
  const q = useQuery({ queryKey: ['issue', number], queryFn: () => api.issue(number) });
  return (
    <div className="flex h-full max-h-dvh flex-col">
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-line px-4">
        <span className="tnum text-xs text-ink-3">{q.data?.publicId ?? `SH-${number}`}</span>
        <div className="flex items-center gap-1">
          <Link to={`/i/${number}`} target="_blank" className="flex size-8 items-center justify-center rounded-ctl text-ink-3 hover:bg-ink/5 hover:text-ink" aria-label="Open public page" title="Open public page">
            <ArrowUpRight className="size-4" />
          </Link>
          <button type="button" onClick={onClose} className="flex size-8 items-center justify-center rounded-ctl text-ink-3 hover:bg-ink/5 hover:text-ink" aria-label="Close panel" title="Close (Esc)">
            <X className="size-4" />
          </button>
        </div>
      </div>
      {q.isPending ? <Spinner /> : q.isError ? <div className="p-4"><Notice tone="error">{q.error.message}</Notice></div> : <PanelBody issue={q.data} />}
    </div>
  );
}

function PanelBody({ issue }: { issue: IssueDetail }) {
  const ev = issue.evidence.at(-1);
  const first = issue.reports[0];
  const due = hoursUntil(issue.slaDueAt);
  return (
    <div className="flex-1 space-y-6 overflow-y-auto p-4 pb-10">
      <div>
        <h2 className="text-[17px] leading-snug font-semibold">{issue.title}</h2>
        <p className="mt-1 text-xs text-ink-3">
          {issue.categoryLabel} · {issue.department}
          {issue.ward && <> · Ward {issue.ward.code}</>}
        </p>
        <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          <StatusText status={issue.status} />
          {issue.assignee && <span className="text-ink-2">{issue.assignee.name}</span>}
          {!issue.resolvedAt && !['verified', 'rejected'].includes(issue.status) && (
            <span className={due < 0 ? 'font-medium text-danger' : 'text-ink-2'}>
              {due < 0 ? `${duration(-due)} past target` : `${duration(due)} to target`}
            </span>
          )}
          {issue.underReview && <span className="font-medium text-st-open">Held for review</span>}
        </div>
      </div>

      <Actions issue={issue} />

      {ev && first ? (
        <BeforeAfter before={first.photoUrl} after={ev.photoUrl} className="max-h-80 !rounded-card" />
      ) : (
        first && <img src={first.photoUrl} alt="" className="aspect-[4/3] max-h-80 w-full rounded-card bg-line object-cover" />
      )}

      {ev && (
        <section className="space-y-2">
          <h3 className="text-xs font-medium text-ink-3">Repair evidence</h3>
          <p className="text-[13px] text-ink-2">
            Taken {ev.deviceDistanceM !== null ? `${distance(ev.deviceDistanceM)} from the spot` : 'on site'}, {timeAgo(ev.createdAt)}.
            {ev.note && <> “{ev.note}”</>}
          </p>
          {ev.visionDetail && <p className="text-[13px] text-ink-2">Image check: {ev.visionDetail}</p>}
          {ev.flags.length > 0 && (
            <ul className="space-y-1 text-[13px]">
              {ev.flags.map((f) => (
                <li key={f} className={f === 'vision_unavailable' ? 'text-ink-3' : 'font-medium text-st-reopened'}>
                  {EVIDENCE_FLAG_LABEL[f] ?? f}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section>
        <h3 className="mb-2 text-xs font-medium text-ink-3">Reports ({issue.reports.length})</h3>
        <ul className="divide-y divide-line rounded-card border border-line">
          {issue.reports.map((r) => (
            <li key={r.id} className="flex gap-3 p-3">
              <img src={r.photoUrl} alt="" className="size-12 shrink-0 rounded-ctl bg-line object-cover" />
              <div className="min-w-0 flex-1 text-[13px]">
                <div className="flex justify-between gap-2">
                  <span className="font-medium">{r.reporterName ?? 'Citizen'}</span>
                  <span className="text-xs text-ink-3">{timeAgo(r.createdAt)}</span>
                </div>
                {r.description && <p className="mt-0.5 text-ink-2">{r.description}</p>}
                {r.held && <p className="mt-1 text-xs font-medium text-st-open">Held · spam score {r.spamScore}</p>}
                {r.spamFlags && r.spamFlags.length > 0 && <p className="mt-0.5 text-xs text-ink-3">{r.spamFlags.join(' · ')}</p>}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-card border border-line p-4">
        <PriorityExplainer issue={issue} />
      </section>

      <Nearby issue={issue} />

      <section>
        <h3 className="mb-3 text-xs font-medium text-ink-3">History</h3>
        <Timeline events={issue.events} compact />
      </section>
    </div>
  );
}

function Nearby({ issue }: { issue: IssueDetail }) {
  const { user } = useMe();
  const q = useQuery({ queryKey: ['similar', issue.number], queryFn: () => api.similar(issue.number), enabled: isManager(user) });
  if (!q.data?.length) return null;
  return (
    <section>
      <h3 className="mb-2 text-xs font-medium text-ink-3">Other issues within 150 m</h3>
      <ul className="space-y-1 text-[13px]">
        {q.data.map((s) => (
          <li key={s.number} className="flex justify-between gap-2">
            <Link to={`?issue=${s.number}`} className="truncate text-teal hover:underline">
              {s.publicId} · {s.title}
            </Link>
            <StatusText status={s.status} className="shrink-0 text-xs" />
          </li>
        ))}
      </ul>
    </section>
  );
}

// ------------------------------------------------------------------ actions

function useAct(issue: IssueDetail) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (v: { action: Action; note?: string; assigneeId?: string; reason?: RejectReason }) =>
      api.act(issue.number, v.action, { note: v.note, assigneeId: v.assigneeId, reason: v.reason }),
    onSuccess: (d) => {
      qc.setQueryData(['issue', issue.number], d);
      void qc.invalidateQueries({ queryKey: ['issues'] });
      void qc.invalidateQueries({ queryKey: ['review'] });
      toast(`${d.publicId}: ${d.status.replace('_', ' ')}`);
    },
  });
}

function Actions({ issue }: { issue: IssueDetail }) {
  const { user } = useMe();
  const qc = useQueryClient();
  const act = useAct(issue);
  const can = (a: Action) => issue.allowedActions.includes(a);
  const [dialog, setDialog] = useState<null | 'resolve' | 'reject' | 'reject_fix' | 'escalate'>(null);
  const manager = isManager(user);
  const active = !['verified', 'rejected'].includes(issue.status);

  const escalate = useMutation({
    mutationFn: (note: string) => api.escalate(issue.number, note || undefined),
    onSuccess: (d) => {
      qc.setQueryData(['issue', issue.number], d);
      void qc.invalidateQueries({ queryKey: ['issues'] });
      setDialog(null);
    },
  });

  const any = can('assign') || can('start') || can('resolve') || can('approve_fix') || can('reject') || can('restore');
  if (!any && !(manager && active && !issue.escalated)) return null;

  return (
    <section className="space-y-3 rounded-card border border-line bg-paper p-3.5">
      {can('assign') && <AssignControl issue={issue} />}
      <div className="flex flex-wrap gap-2">
        {can('start') && (
          <Button size="sm" loading={act.isPending} onClick={() => act.mutate({ action: 'start' })}>
            Start work
          </Button>
        )}
        {can('resolve') && (
          <Button size="sm" onClick={() => setDialog('resolve')}>
            Mark fixed…
          </Button>
        )}
        {can('approve_fix') && (
          <Button size="sm" loading={act.isPending} onClick={() => act.mutate({ action: 'approve_fix' })}>
            Approve repair
          </Button>
        )}
        {can('reject_fix') && (
          <Button size="sm" variant="secondary" onClick={() => setDialog('reject_fix')}>
            Send back…
          </Button>
        )}
        {can('restore') && (
          <Button size="sm" variant="secondary" loading={act.isPending} onClick={() => act.mutate({ action: 'restore' })}>
            Restore
          </Button>
        )}
        {manager && active && !issue.escalated && (
          <Button size="sm" variant="secondary" onClick={() => setDialog('escalate')}>
            Escalate
          </Button>
        )}
        {can('reject') && (
          <Button size="sm" variant="ghost" className="ml-auto text-danger hover:text-danger" onClick={() => setDialog('reject')}>
            Close without action…
          </Button>
        )}
      </div>
      <FieldError>{act.error?.message}</FieldError>

      <ResolveDialog issue={issue} open={dialog === 'resolve'} onClose={() => setDialog(null)} />
      <NoteDialog
        open={dialog === 'reject_fix'}
        title="Send the repair back"
        label="What is wrong with the repair?"
        cta="Send back"
        busy={act.isPending}
        error={act.error?.message}
        onClose={() => setDialog(null)}
        onSubmit={(note) => act.mutate({ action: 'reject_fix', note }, { onSuccess: () => setDialog(null) })}
      />
      <NoteDialog
        open={dialog === 'escalate'}
        title="Escalate this issue"
        label="Reason (optional)"
        cta="Escalate"
        optional
        busy={escalate.isPending}
        error={escalate.error?.message}
        onClose={() => setDialog(null)}
        onSubmit={(note) => escalate.mutate(note)}
      />
      <RejectDialog issue={issue} open={dialog === 'reject'} onClose={() => setDialog(null)} />
    </section>
  );
}

function AssignControl({ issue }: { issue: IssueDetail }) {
  const act = useAct(issue);
  const engineers = useQuery({ queryKey: ['engineers', issue.ward?.code], queryFn: () => api.engineers(issue.ward?.code) });
  const all = useQuery({ queryKey: ['engineers', 'all'], queryFn: () => api.engineers(), enabled: engineers.data?.length === 0 });
  const list = engineers.data?.length ? engineers.data : (all.data ?? []);
  const [id, setId] = useState(issue.assignee?.id ?? '');
  return (
    <div className="flex gap-2">
      <select
        aria-label="Engineer"
        value={id}
        onChange={(e) => setId(e.target.value)}
        className="h-8 min-w-0 flex-1 rounded-ctl border border-line-strong bg-surface px-2 text-[13px] focus:border-teal focus:outline-none"
      >
        <option value="">Choose engineer…</option>
        {list.map((u) => (
          <option key={u.id} value={u.id}>
            {u.fullName}
            {u.wardCode ? ` (${u.wardCode})` : ''}
          </option>
        ))}
      </select>
      <Button size="sm" disabled={!id || id === issue.assignee?.id} loading={act.isPending} onClick={() => act.mutate({ action: 'assign', assigneeId: id })}>
        {issue.assignee ? 'Reassign' : 'Assign'}
      </Button>
    </div>
  );
}

function NoteDialog(p: {
  open: boolean;
  title: string;
  label: string;
  cta: string;
  optional?: boolean;
  busy: boolean;
  error?: string;
  onClose: () => void;
  onSubmit: (note: string) => void;
}) {
  const [note, setNote] = useState('');
  return (
    <Dialog
      open={p.open}
      onClose={p.onClose}
      title={p.title}
      footer={
        <>
          <Button variant="ghost" onClick={p.onClose}>Cancel</Button>
          <Button loading={p.busy} disabled={!p.optional && note.trim().length < 5} onClick={() => p.onSubmit(note.trim())}>
            {p.cta}
          </Button>
        </>
      }
    >
      <Label htmlFor="note-dialog">{p.label}</Label>
      <Textarea id="note-dialog" autoFocus value={note} onChange={(e) => setNote(e.target.value)} />
      <FieldError>{p.error}</FieldError>
    </Dialog>
  );
}

function RejectDialog({ issue, open, onClose }: { issue: IssueDetail; open: boolean; onClose: () => void }) {
  const act = useAct(issue);
  const [reason, setReason] = useState<RejectReason>('duplicate');
  const [note, setNote] = useState('');
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Close without action"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="danger" loading={act.isPending} onClick={() => act.mutate({ action: 'reject', reason, note: note.trim() || undefined }, { onSuccess: onClose })}>
            Close issue
          </Button>
        </>
      }
    >
      <fieldset className="space-y-2">
        <legend className="mb-2 text-[13px] font-medium">Reason</legend>
        {(Object.keys(REJECT_LABEL) as RejectReason[]).map((r) => (
          <label key={r} className="flex items-center gap-2.5 text-sm">
            <input type="radio" name="reason" checked={reason === r} onChange={() => setReason(r)} className="accent-teal" />
            {REJECT_LABEL[r]}
          </label>
        ))}
      </fieldset>
      {reason === 'spam' && (
        <div className="mt-3">
          <Notice tone="warn">Marking as spam lowers the trust score of everyone who reported it.</Notice>
        </div>
      )}
      <div className="mt-4">
        <Label htmlFor="reject-note" hint="Shown publicly">Note</Label>
        <Textarea id="reject-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Duplicate of SH-1042" />
      </div>
      <FieldError>{act.error?.message}</FieldError>
    </Dialog>
  );
}

function ResolveDialog({ issue, open, onClose }: { issue: IssueDetail; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [photo, setPhoto] = useState<File | null>(null);
  const [note, setNote] = useState('');
  const [pos, setPos] = useState<[number, number] | null>(null);
  const [posError, setPosError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);

  const locate = async () => {
    setLocating(true);
    setPosError(null);
    try {
      setPos(await currentPosition(15_000));
    } catch (e) {
      setPosError(e instanceof LocationError ? e.message : 'Could not get your location.');
    } finally {
      setLocating(false);
    }
  };

  const resolve = useMutation({
    mutationFn: () => api.resolve(issue.number, { photo: photo!, deviceLat: pos![0], deviceLon: pos![1], note: note.trim() || undefined }),
    onSuccess: (d) => {
      qc.setQueryData(['issue', issue.number], d);
      void qc.invalidateQueries({ queryKey: ['issues'] });
      toast(`${d.publicId} marked fixed. The reporters will be asked to confirm.`);
      setPhoto(null);
      setNote('');
      onClose();
    },
  });

  const far = pos ? Math.hypot((pos[0] - issue.lat) * 111_000, (pos[1] - issue.lon) * 105_000) : null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Mark as fixed"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={resolve.isPending} disabled={!photo || !pos} onClick={() => resolve.mutate()}>
            Submit repair
          </Button>
        </>
      }
    >
      <p className="mb-4 text-[13px] text-ink-2">
        Take the photo on site, from roughly where the citizen stood. It is checked against your location and the
        original photo before the issue moves on.
      </p>
      <PhotoPicker value={photo} onChange={setPhoto} label="Photo of the repair" hint="Same angle as the original photo if you can." />
      <div className="mt-4 flex items-center gap-3">
        <Button variant="secondary" size="sm" loading={locating} icon={<Crosshair className="size-4" aria-hidden />} onClick={locate}>
          {pos ? 'Update my location' : 'Use my location'}
        </Button>
        {far !== null && (
          <span className={far > 100 ? 'text-[13px] font-medium text-danger' : 'text-[13px] text-ink-2'}>
            About {distance(far)} from the issue{far > 100 && '. Move within 100 m'}
          </span>
        )}
      </div>
      <FieldError>{posError}</FieldError>
      <div className="mt-4">
        <Label htmlFor="resolve-note" hint="Optional">What was done</Label>
        <Textarea id="resolve-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Pothole cut, filled with hot mix and rolled." />
      </div>
      {resolve.error && (
        <div className="mt-3">
          <Notice tone="error">{resolve.error.message}</Notice>
        </div>
      )}
    </Dialog>
  );
}
