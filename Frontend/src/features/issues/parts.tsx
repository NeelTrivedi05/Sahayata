import { Camera, ImagePlus } from 'lucide-react';
import { useId, useRef, useState, type ChangeEvent, type KeyboardEvent, type PointerEvent } from 'react';
import { EVENT_LABEL, dateTime, STATUS_HEX, timeAgo } from '@/lib/format';
import type { IssueEvent } from '@/lib/types';
import { cx } from '@/ui';

// ------------------------------------------------------------------ Before / after

export function BeforeAfter({ before, after, className }: { before: string; after: string; className?: string }) {
  const [pos, setPos] = useState(50);
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const move = (clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    setPos(Math.min(100, Math.max(0, ((clientX - r.left) / r.width) * 100)));
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowLeft') setPos((p) => Math.max(0, p - 5));
    if (e.key === 'ArrowRight') setPos((p) => Math.min(100, p + 5));
  };

  return (
    <div
      ref={box}
      className={cx('relative aspect-[4/3] touch-none overflow-hidden rounded-sheet bg-line select-none', className)}
      onPointerDown={(e: PointerEvent) => {
        dragging.current = true;
        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
        move(e.clientX);
      }}
      onPointerMove={(e) => dragging.current && move(e.clientX)}
      onPointerUp={() => (dragging.current = false)}
    >
      <img src={after} alt="After the repair" className="absolute inset-0 size-full object-cover" draggable={false} />
      <div className="absolute inset-0 overflow-hidden" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}>
        <img src={before} alt="As reported" className="absolute inset-0 size-full object-cover" draggable={false} />
      </div>
      <span className="absolute top-3 left-3 rounded-ctl bg-ink/70 px-2 py-1 text-xs font-medium text-white">Reported</span>
      <span className="absolute top-3 right-3 rounded-ctl bg-ink/70 px-2 py-1 text-xs font-medium text-white">After repair</span>
      <div className="absolute inset-y-0 w-0.5 bg-white shadow" style={{ left: `${pos}%` }}>
        <button
          type="button"
          role="slider"
          aria-label="Compare before and after"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(pos)}
          onKeyDown={onKey}
          className="absolute top-1/2 left-1/2 flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-ink shadow-float"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
            <path d="M6 4 2 8l4 4M10 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" />
          </svg>
        </button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Timeline

export function Timeline({ events, compact }: { events: IssueEvent[]; compact?: boolean }) {
  const shown = [...events].reverse();
  return (
    <ol className="relative">
      {shown.map((e, i) => {
        const color = e.toStatus ? STATUS_HEX[e.toStatus] : '#7c8785';
        const refused = e.action === 'resolve_refused';
        return (
          <li key={`${e.createdAt}-${i}`} className="relative flex gap-3 pb-5 last:pb-0">
            {i < shown.length - 1 && <span className="absolute top-4 bottom-0 left-[5px] w-px bg-line" aria-hidden />}
            <span
              className="relative mt-1.5 size-[11px] shrink-0 rounded-full border-2 bg-surface"
              style={{ borderColor: refused ? '#b91c1c' : color }}
              aria-hidden
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <p className={cx('font-medium', compact ? 'text-[13px]' : 'text-sm', refused && 'text-danger')}>
                  {EVENT_LABEL[e.action] ?? e.action}
                  {typeof e.data.assignee === 'string' && <span className="font-normal text-ink-2"> to {e.data.assignee}</span>}
                </p>
                <time className="tnum text-xs text-ink-3" dateTime={e.createdAt} title={dateTime(e.createdAt)}>
                  {timeAgo(e.createdAt)}
                </time>
              </div>
              <p className="text-xs text-ink-3">{e.actor}</p>
              {e.note && <p className="mt-1 text-[13px] leading-relaxed text-ink-2">“{e.note}”</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

// ------------------------------------------------------------------ Photo picker

/** Opens the rear camera on phones, the file picker elsewhere. */
export function PhotoPicker({
  value,
  onChange,
  label = 'Take a photo',
  hint = 'Show the problem clearly. Faces and number plates are not needed.',
}: {
  value: File | null;
  onChange: (f: File | null) => void;
  label?: string;
  hint?: string;
}) {
  const id = useId();
  const [preview, setPreview] = useState<string | null>(null);
  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0] ?? null;
    if (preview) URL.revokeObjectURL(preview);
    setPreview(f ? URL.createObjectURL(f) : null);
    onChange(f);
    e.target.value = '';
  };
  return (
    <div>
      <input id={id} type="file" accept="image/*" capture="environment" className="sr-only" onChange={pick} />
      {value && preview ? (
        <div className="relative overflow-hidden rounded-sheet bg-line">
          <img src={preview} alt="Your photo" className="max-h-[52vh] w-full object-cover" />
          <label
            htmlFor={id}
            className="absolute right-3 bottom-3 inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-ctl bg-surface px-3 text-[13px] font-medium shadow-float"
          >
            <ImagePlus className="size-4" aria-hidden /> Retake
          </label>
        </div>
      ) : (
        <label
          htmlFor={id}
          className="flex aspect-[4/3] cursor-pointer flex-col items-center justify-center gap-3 rounded-sheet border-2 border-dashed border-line-strong bg-surface text-center transition-colors hover:border-teal hover:bg-teal-wash/40"
        >
          <Camera className="size-8 text-teal" strokeWidth={1.5} aria-hidden />
          <span className="text-[15px] font-medium text-ink">{label}</span>
          <span className="max-w-64 text-[13px] text-ink-3">{hint}</span>
        </label>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Progress rail

const STEPS: { key: string; label: string }[] = [
  { key: 'open', label: 'Reported' },
  { key: 'assigned', label: 'Assigned' },
  { key: 'in_progress', label: 'Being fixed' },
  { key: 'resolved', label: 'Fixed' },
  { key: 'verified', label: 'Confirmed' },
];

export function ProgressRail({ status }: { status: string }) {
  const map: Record<string, number> = { open: 0, reopened: 1, assigned: 1, in_progress: 2, resolved: 3, verified: 4 };
  const at = map[status] ?? 0;
  if (status === 'rejected') return null;
  return (
    <ol className="grid grid-cols-5 gap-1" aria-label="Progress">
      {STEPS.map((s, i) => (
        <li key={s.key} className="min-w-0">
          <span
            className={cx('block h-1 rounded-full transition-colors duration-200', i <= at ? 'bg-teal' : 'bg-line')}
            aria-hidden
          />
          <span className="sr-only">
            {s.label}
            {i === at ? ' (current step)' : i < at ? ' (done)' : ''}
          </span>
        </li>
      ))}
    </ol>
  );
}
