import { Loader2 } from 'lucide-react';
import {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react';
import { STATUS_LABEL, STATUS_TONE } from '@/lib/format';
import type { Status } from '@/lib/types';

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

// ------------------------------------------------------------------ Button

type Variant = 'primary' | 'cta' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

const VARIANT: Record<Variant, string> = {
  primary: 'bg-teal text-white hover:bg-teal-ink disabled:bg-teal/40',
  cta: 'bg-saffron text-white hover:bg-saffron-ink disabled:bg-saffron/40 shadow-float',
  secondary:
    'bg-surface text-ink border border-line-strong hover:border-ink-3 hover:bg-canvas disabled:text-ink-3',
  ghost: 'text-ink-2 hover:text-ink hover:bg-ink/5 disabled:text-ink-3',
  danger: 'bg-surface text-danger border border-danger/30 hover:bg-danger/5 disabled:opacity-50',
};
const SIZE: Record<Size, string> = {
  sm: 'h-8 px-3 text-[13px] gap-1.5',
  md: 'h-10 px-4 text-sm gap-2',
  lg: 'h-12 px-5 text-[15px] gap-2',
};

export function buttonClass(variant: Variant = 'primary', size: Size = 'md', className?: string): string {
  return cx(
    'inline-flex shrink-0 items-center justify-center rounded-ctl font-medium whitespace-nowrap',
    'transition-colors duration-150 ease-out select-none',
    VARIANT[variant],
    SIZE[size],
    className,
  );
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', loading, icon, className, children, disabled, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={buttonClass(variant, size, className)}
      {...rest}
    >
      {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
});

// ------------------------------------------------------------------ Fields

export function Label({ children, htmlFor, hint }: { children: ReactNode; htmlFor?: string; hint?: ReactNode }) {
  return (
    <div className="mb-1.5 flex items-baseline justify-between gap-3">
      <label htmlFor={htmlFor} className="text-[13px] font-medium text-ink">
        {children}
      </label>
      {hint && <span className="text-xs text-ink-3">{hint}</span>}
    </div>
  );
}

const FIELD =
  'w-full rounded-ctl border border-line-strong bg-surface px-3 text-[15px] text-ink placeholder:text-ink-3 ' +
  'transition-colors focus:border-teal focus:outline-none focus:ring-2 focus:ring-teal/15 ' +
  'aria-[invalid=true]:border-danger';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...rest },
  ref,
) {
  return <input ref={ref} className={cx(FIELD, 'h-11', className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function Textarea({ className, ...rest }, ref) {
    return <textarea ref={ref} className={cx(FIELD, 'min-h-24 py-2.5 leading-relaxed', className)} {...rest} />;
  },
);

export function FieldError({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="mt-1.5 text-[13px] text-danger">
      {children}
    </p>
  );
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'error'; children: ReactNode }) {
  const tones = {
    info: 'border-teal/20 bg-teal-wash text-teal-ink',
    warn: 'border-st-open/25 bg-st-open/5 text-[#7c3a06]',
    error: 'border-danger/25 bg-danger/5 text-danger',
  } as const;
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={cx('rounded-ctl border px-3.5 py-3 text-sm leading-relaxed', tones[tone])}>
      {children}
    </div>
  );
}

// ------------------------------------------------------------------ Status & priority

export function StatusText({ status, className }: { status: Status; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 font-medium', STATUS_TONE[status], className)}>
      <svg viewBox="0 0 8 8" className="size-2" aria-hidden>
        <rect width="8" height="8" rx="1.5" fill="currentColor" />
      </svg>
      {STATUS_LABEL[status]}
    </span>
  );
}

export function priorityColor(score: number): string {
  if (score >= 75) return '#b91c1c';
  if (score >= 55) return '#c2410c';
  if (score >= 35) return '#b45309';
  return '#7c8785';
}

export function PriorityBar({ score, width = 56 }: { score: number; width?: number }) {
  return (
    <span className="inline-flex items-center gap-2" title={`Priority ${score} of 100`}>
      <span className="tnum w-6 text-right text-[13px] font-semibold" style={{ color: priorityColor(score) }}>
        {score}
      </span>
      <span className="relative h-1.5 overflow-hidden rounded-full bg-line" style={{ width }} aria-hidden>
        <span
          className="absolute inset-y-0 left-0 rounded-full"
          style={{ width: `${score}%`, background: priorityColor(score) }}
        />
      </span>
    </span>
  );
}

// ------------------------------------------------------------------ Misc

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-16 text-sm text-ink-3" role="status">
      <Loader2 className="size-4 animate-spin" aria-hidden />
      {label}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="px-6 py-14 text-center">
      <p className="text-[15px] font-medium text-ink">{title}</p>
      {children && <div className="mx-auto mt-1.5 max-w-sm text-sm text-ink-2">{children}</div>}
    </div>
  );
}

export function Avatar({ name, src, size = 32 }: { name: string; src?: string | null; size?: number }) {
  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return src ? (
    <img src={src} alt="" width={size} height={size} className="rounded-full object-cover" referrerPolicy="no-referrer" />
  ) : (
    <span
      className="inline-flex items-center justify-center rounded-full bg-teal-wash font-semibold text-teal"
      style={{ width: size, height: size, fontSize: size * 0.38 }}
      aria-hidden
    >
      {initials}
    </span>
  );
}

// ------------------------------------------------------------------ Toast

interface ToastItem {
  id: number;
  text: string;
  tone: 'ok' | 'error';
}
const ToastCtx = createContext<(text: string, tone?: 'ok' | 'error') => void>(() => undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const push = useCallback((text: string, tone: 'ok' | 'error' = 'ok') => {
    const id = ++seq.current;
    setItems((xs) => [...xs, { id, text, tone }]);
    window.setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), 4200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-4 z-[2000] flex flex-col items-center gap-2 px-4"
      >
        {items.map((t) => (
          <div
            key={t.id}
            className={cx(
              'pointer-events-auto max-w-md rounded-card px-4 py-3 text-sm shadow-float',
              'animate-[toast-in_240ms_var(--ease-out)]',
              t.tone === 'ok' ? 'bg-ink text-white' : 'bg-danger text-white',
            )}
          >
            {t.text}
          </div>
        ))}
      </div>
      <style>{'@keyframes toast-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}'}</style>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);

// ------------------------------------------------------------------ Dialog

export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className={cx(
        'm-auto w-[calc(100%-2rem)] rounded-sheet bg-surface p-0 text-ink shadow-float backdrop:bg-ink/40',
        wide ? 'max-w-2xl' : 'max-w-md',
      )}
    >
      {open && (
        <div className="flex max-h-[85vh] flex-col">
          <h2 className="border-b border-line px-5 py-4 text-[15px] font-semibold">{title}</h2>
          <div className="overflow-y-auto px-5 py-4">{children}</div>
          {footer && <div className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}
