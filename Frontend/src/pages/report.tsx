import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PhotoPicker } from '@/features/issues/parts';
import { IssueMap } from '@/features/map/IssueMap';
import { api, ApiError, type ReportPayload } from '@/lib/api';
import { distance, timeAgo } from '@/lib/format';
import { currentPosition, LocationError, streetName } from '@/lib/geo';
import { meKey } from '@/lib/session';
import type { Category, DuplicateCandidate, SubmitResult } from '@/lib/types';
import { Button, buttonClass, cx, FieldError, Input, Label, Notice, StatusText, Textarea } from '@/ui';

type Step = 'photo' | 'place' | 'details' | 'duplicate' | 'done';

export default function ReportPage() {
  const [params] = useSearchParams();
  const attachTo = params.get('attach') ? Number(params.get('attach')) : undefined;
  const qc = useQueryClient();

  const meta = useQuery({ queryKey: ['meta'], queryFn: api.meta, staleTime: Infinity });
  const target = useQuery({ queryKey: ['issue', attachTo], queryFn: () => api.issue(attachTo!), enabled: attachTo !== undefined });

  const [step, setStep] = useState<Step>('photo');
  const [photo, setPhoto] = useState<File | null>(null);
  const [point, setPoint] = useState<[number, number] | null>(null);
  const [start, setStart] = useState<[number, number] | undefined>();
  const [locNote, setLocNote] = useState<string | null>(null);
  const [address, setAddress] = useState('');
  const [category, setCategory] = useState<Category | null>(null);
  const [suggested, setSuggested] = useState<Category | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [candidates, setCandidates] = useState<DuplicateCandidate[]>([]);
  const [result, setResult] = useState<SubmitResult | null>(null);
  const top = useRef<HTMLDivElement>(null);

  useEffect(() => {
    top.current?.scrollIntoView({ block: 'start' });
  }, [step]);
  useEffect(() => {
    if (target.data) setCategory(target.data.category);
  }, [target.data]);

  // Ask for a category suggestion from the photo while the citizen places the pin.
  useEffect(() => {
    if (!photo || !meta.data?.visionEnabled || attachTo) return;
    let cancelled = false;
    api
      .suggest(photo)
      .then((s) => {
        if (cancelled || !s.available || !s.category) return;
        setSuggested(s.category as Category);
        setCategory((c) => c ?? (s.category as Category));
        setTitle((t) => t || s.title || '');
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [photo, meta.data?.visionEnabled, attachTo]);

  // Place step: start at the device location when we can.
  useEffect(() => {
    if (step !== 'place' || start) return;
    currentPosition()
      .then((p) => setStart(p))
      .catch((e: unknown) => {
        setLocNote(e instanceof LocationError ? e.message : 'Could not get your location.');
        setStart(target.data ? [target.data.lat, target.data.lon] : undefined);
      });
  }, [step, start, target.data]);

  // Street name for the chosen point, after the map settles.
  useEffect(() => {
    if (!point || step !== 'place') return;
    const t = window.setTimeout(() => {
      void streetName(point[0], point[1]).then((s) => s && setAddress(s));
    }, 700);
    return () => window.clearTimeout(t);
  }, [point, step]);

  const submit = useMutation({
    mutationFn: (extra: Partial<ReportPayload>) =>
      api.submitReport({
        photo: photo!,
        category: category!,
        lat: point![0],
        lon: point![1],
        title: title.trim() || undefined,
        description: description.trim() || undefined,
        address: address.trim() || undefined,
        attachTo,
        ...extra,
      }),
    onSuccess: (r) => {
      setResult(r);
      qc.setQueryData(meKey, { user: r.user });
      qc.setQueryData(['issue', r.issue.number], r.issue);
      void qc.invalidateQueries({ queryKey: ['issues'] });
      setStep('done');
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'possible_duplicate') {
        setCandidates((e.extra.candidates as DuplicateCandidate[]) ?? []);
        setStep('duplicate');
      }
    },
  });

  const steps: Step[] = ['photo', 'place', 'details'];
  const idx = steps.indexOf(step);

  return (
    <div ref={top} className="mx-auto w-full max-w-xl scroll-mt-20 px-4 pt-6 pb-16 sm:px-6">
      {step !== 'done' && (
        <div className="mb-6 flex items-center gap-3">
          {idx > 0 || step === 'duplicate' ? (
            <button
              type="button"
              aria-label="Back"
              onClick={() => setStep(step === 'duplicate' ? 'details' : steps[idx - 1]!)}
              className="-ml-2 flex size-9 items-center justify-center rounded-ctl text-ink-2 hover:bg-ink/5"
            >
              <ArrowLeft className="size-5" />
            </button>
          ) : (
            <Link to={attachTo ? `/i/${attachTo}` : '/'} className="-ml-1 text-sm text-ink-2 hover:text-ink">
              Cancel
            </Link>
          )}
          <ol className="flex flex-1 gap-1.5" aria-label={`Step ${idx === -1 ? 3 : idx + 1} of 3`}>
            {steps.map((s, i) => (
              <li key={s} className={cx('h-1 flex-1 rounded-full', i <= Math.max(idx, step === 'duplicate' ? 2 : -1) ? 'bg-teal' : 'bg-line')} />
            ))}
          </ol>
        </div>
      )}

      {attachTo && target.data && step !== 'done' && (
        <div className="mb-6">
          <Notice>
            Adding your report to <strong className="font-medium">{target.data.title}</strong>. Take your own photo of
            it from where you are.
          </Notice>
        </div>
      )}

      {step === 'photo' && (
        <section>
          <h1 className="headline text-[30px]">What’s the problem?</h1>
          <p className="mt-2 mb-6 text-ink-2">Start with a photo. It is the strongest evidence the ward gets.</p>
          <PhotoPicker value={photo} onChange={setPhoto} />
          <Button size="lg" className="mt-6 w-full" disabled={!photo} onClick={() => setStep('place')}>
            Continue
          </Button>
        </section>
      )}

      {step === 'place' && (
        <section>
          <h1 className="headline text-[30px]">Where is it?</h1>
          <p className="mt-2 mb-4 text-ink-2">Move the map until the pin sits on the problem.</p>
          {locNote && (
            <div className="mb-3">
              <Notice tone="warn">{locNote}</Notice>
            </div>
          )}
          <IssueMap
            picker
            center={start}
            zoom={18}
            onPick={(lat, lon) => setPoint([lat, lon])}
            className="h-[46dvh] rounded-sheet border border-line"
          />
          <div className="mt-4">
            <Label htmlFor="address" hint="Optional">
              Nearest landmark or street
            </Label>
            <Input id="address" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="e.g. Outside Gate 2, Hill Road" maxLength={240} />
          </div>
          <Button size="lg" className="mt-6 w-full" disabled={!point} onClick={() => setStep('details')}>
            This is the spot
          </Button>
        </section>
      )}

      {step === 'details' && (
        <section>
          <h1 className="headline text-[30px]">A few details</h1>
          <fieldset className="mt-6">
            <legend className="mb-2 text-[13px] font-medium">Type of problem</legend>
            <div className="grid grid-cols-2 gap-2">
              {meta.data?.categories.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  aria-pressed={category === c.value}
                  disabled={attachTo !== undefined}
                  onClick={() => setCategory(c.value)}
                  className={cx(
                    'min-h-12 rounded-ctl border px-3 py-2 text-left text-sm transition-colors',
                    category === c.value
                      ? 'border-teal bg-teal-wash font-medium text-teal-ink'
                      : 'border-line-strong bg-surface text-ink hover:border-ink-3 disabled:opacity-50',
                  )}
                >
                  {c.label}
                </button>
              ))}
            </div>
            {suggested && category === suggested && (
              <p className="mt-2 text-xs text-ink-3">Suggested from your photo. Change it if it’s wrong.</p>
            )}
          </fieldset>

          {!attachTo && (
            <div className="mt-6">
              <Label htmlFor="title" hint="Optional">
                Short title
              </Label>
              <Input id="title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140} placeholder="e.g. Deep pothole in the left lane" />
            </div>
          )}
          <div className="mt-4">
            <Label htmlFor="desc" hint="Optional">
              Anything the ward should know?
            </Label>
            <Textarea
              id="desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={2000}
              placeholder="How long has it been like this? Who is affected?"
            />
          </div>

          <FieldError>{submit.error && !(submit.error instanceof ApiError && submit.error.code === 'possible_duplicate') ? submit.error.message : null}</FieldError>
          <Button size="lg" variant="cta" className="mt-6 w-full" disabled={!category} loading={submit.isPending} onClick={() => submit.mutate({})}>
            Send report
          </Button>
          <p className="mt-3 text-center text-xs text-ink-3">
            Your name is never shown publicly. Location data inside the photo is removed.
          </p>
        </section>
      )}

      {step === 'duplicate' && (
        <DuplicateStep
          candidates={candidates}
          busy={submit.isPending}
          error={submit.error?.message}
          onSame={(n) => submit.mutate({ attachTo: n })}
          onDifferent={() => submit.mutate({ forceNew: true })}
        />
      )}

      {step === 'done' && result && <Done result={result} onAnother={() => window.location.assign('/report')} />}
    </div>
  );
}

function DuplicateStep({
  candidates,
  busy,
  error,
  onSame,
  onDifferent,
}: {
  candidates: DuplicateCandidate[];
  busy: boolean;
  error?: string;
  onSame: (n: number) => void;
  onDifferent: () => void;
}) {
  const issues = useQueries({
    queries: candidates.slice(0, 3).map((c) => ({ queryKey: ['issue', c.number], queryFn: () => api.issue(c.number) })),
  });
  return (
    <section>
      <h1 className="headline text-[30px]">Is it one of these?</h1>
      <p className="mt-2 mb-6 text-ink-2">
        Someone already reported something similar nearby. Adding to an existing report pushes it up the queue faster
        than a new one.
      </p>
      <ul className="space-y-3">
        {candidates.slice(0, 3).map((c, i) => {
          const d = issues[i]?.data;
          return (
            <li key={c.number} className="overflow-hidden rounded-card border border-line bg-surface">
              <div className="flex gap-3.5 p-3.5">
                <div className="size-20 shrink-0 overflow-hidden rounded-ctl bg-line">
                  {d?.coverPhotoUrl && <img src={d.coverPhotoUrl} alt="" className="size-full object-cover" />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] leading-snug font-medium">{d?.title ?? `Issue ${c.number}`}</p>
                  <p className="mt-1 text-[13px] text-ink-3">
                    {distance(c.distance_m)} away{d && <> · {timeAgo(d.createdAt)}</>}
                  </p>
                  {d && <StatusText status={d.status} className="mt-1 text-xs" />}
                </div>
              </div>
              <div className="border-t border-line px-3.5 py-2.5">
                <Button size="sm" loading={busy} onClick={() => onSame(c.number)} icon={<Check className="size-4" aria-hidden />}>
                  Yes, same problem
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      <FieldError>{error}</FieldError>
      <Button variant="secondary" size="lg" className="mt-6 w-full" disabled={busy} onClick={onDifferent}>
        No, mine is a different problem
      </Button>
    </section>
  );
}

function Done({ result, onAnother }: { result: SubmitResult; onAnother: () => void }) {
  const { issue, outcome, held } = result;
  const heading =
    outcome === 'already_reported'
      ? 'You already reported this one'
      : outcome === 'merged'
        ? 'Added to an existing report'
        : 'Reported';
  const body = held
    ? 'Your report is being checked before it appears publicly. This happens when several reports arrive quickly or the photo looks unusual. You can still follow it below.'
    : outcome === 'merged'
      ? `${issue.reportCount} citizens have now reported this. More reports move it up the ward’s queue.`
      : outcome === 'already_reported'
        ? 'Nothing new was filed. You can follow its progress below.'
        : `It’s on the ward’s queue as ${issue.publicId}. You’ll be asked to confirm the repair once it is marked fixed.`;
  return (
    <section className="pt-6">
      <div className="flex size-12 items-center justify-center rounded-full bg-teal text-white">
        <Check className="size-6" aria-hidden />
      </div>
      <h1 className="headline mt-5 text-[34px]">{heading}</h1>
      <p className="mt-3 text-[17px] leading-relaxed text-ink-2">{body}</p>
      <div className="mt-8 flex flex-col gap-2 sm:flex-row">
        <Link to={`/i/${issue.number}`} className={buttonClass('primary', 'lg', 'flex-1')}>
          Follow this issue
        </Link>
        <Button variant="secondary" size="lg" className="flex-1" onClick={onAnother}>
          Report something else
        </Button>
      </div>
    </section>
  );
}
