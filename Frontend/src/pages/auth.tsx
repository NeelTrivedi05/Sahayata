import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '@/lib/api';
import { isStaff, useMe, useSignedIn } from '@/lib/session';
import type { User } from '@/lib/types';
import { Button, FieldError, Input, Label } from '@/ui';

interface GoogleId {
  accounts: {
    id: {
      initialize: (o: { client_id: string; callback: (r: { credential: string }) => void }) => void;
      renderButton: (el: HTMLElement, o: Record<string, unknown>) => void;
    };
  };
}
declare global {
  interface Window {
    google?: GoogleId;
  }
}

function loadGoogle(): Promise<GoogleId> {
  return new Promise((resolve, reject) => {
    if (window.google) return resolve(window.google);
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => (window.google ? resolve(window.google) : reject(new Error('Google unavailable')));
    s.onerror = () => reject(new Error('Google unavailable'));
    document.head.appendChild(s);
  });
}

function GoogleButton({ clientId, onUser }: { clientId: string; onUser: (u: User) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const cb = useRef(onUser);
  cb.current = onUser;
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    loadGoogle()
      .then((g) => {
        if (!live || !el.current) return;
        g.accounts.id.initialize({
          client_id: clientId,
          callback: ({ credential }) => {
            api.google(credential).then((u) => cb.current(u), (e: Error) => setError(e.message));
          },
        });
        g.accounts.id.renderButton(el.current, {
          theme: 'outline',
          size: 'large',
          text: 'continue_with',
          shape: 'rectangular',
          width: el.current.clientWidth,
        });
      })
      .catch(() => setError('Google sign-in could not load. Use email instead.'));
    return () => {
      live = false;
    };
  }, [clientId]);
  return (
    <div>
      <div ref={el} className="flex h-11 w-full justify-center" />
      <FieldError>{error}</FieldError>
    </div>
  );
}

export default function AuthPage({ mode }: { mode: 'signin' | 'signup' }) {
  const [params] = useSearchParams();
  const next = params.get('next');
  const nav = useNavigate();
  const signedIn = useSignedIn();
  const { user } = useMe();
  const meta = useQuery({ queryKey: ['meta'], queryFn: api.meta, staleTime: Infinity });
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const done = (u: User) => {
    signedIn(u);
    nav(next && next.startsWith('/') ? next : isStaff(u) ? '/console' : '/', { replace: true });
  };
  const submit = useMutation({
    mutationFn: () => (mode === 'signup' ? api.register({ fullName, email, password }) : api.login({ email, password })),
    onSuccess: done,
  });
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    submit.mutate();
  };

  if (user) return <Navigate to={isStaff(user) ? '/console' : '/'} replace />;
  const fieldErr = (name: string) =>
    (submit.error as { extra?: { fields?: { field: string; message: string }[] } } | null)?.extra?.fields?.find((f) =>
      f.field.toLowerCase().includes(name),
    )?.message;

  return (
    <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-4 py-12">
      <h1 className="headline text-[34px]">{mode === 'signup' ? 'Create your account' : 'Welcome back'}</h1>
      <p className="mt-2 text-ink-2">
        {mode === 'signup'
          ? 'So you can follow your reports and confirm repairs.'
          : 'Sign in to report problems and follow repairs.'}
      </p>

      {meta.data?.googleClientId && (
        <>
          <div className="mt-8">
            <GoogleButton clientId={meta.data.googleClientId} onUser={done} />
          </div>
          <div className="my-6 flex items-center gap-3 text-xs text-ink-3">
            <span className="h-px flex-1 bg-line" /> or with email <span className="h-px flex-1 bg-line" />
          </div>
        </>
      )}

      <form onSubmit={onSubmit} className={meta.data?.googleClientId ? 'space-y-4' : 'mt-8 space-y-4'} noValidate>
        {mode === 'signup' && (
          <div>
            <Label htmlFor="name">Your name</Label>
            <Input id="name" autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
            <FieldError>{fieldErr('name')}</FieldError>
          </div>
        )}
        <div>
          <Label htmlFor="email">Email</Label>
          <Input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <FieldError>{fieldErr('email')}</FieldError>
        </div>
        <div>
          <Label htmlFor="password" hint={mode === 'signup' ? 'At least 8 characters' : undefined}>
            Password
          </Label>
          <Input
            id="password"
            type="password"
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={mode === 'signup' ? 8 : 1}
          />
          <FieldError>{fieldErr('password')}</FieldError>
        </div>
        <FieldError>{submit.error && !fieldErr('') ? submit.error.message : null}</FieldError>
        <Button type="submit" size="lg" className="w-full" loading={submit.isPending}>
          {mode === 'signup' ? 'Create account' : 'Sign in'}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-ink-2">
        {mode === 'signup' ? 'Already have an account? ' : 'New to Sahayata? '}
        <Link
          to={`${mode === 'signup' ? '/signin' : '/signup'}${next ? `?next=${encodeURIComponent(next)}` : ''}`}
          className="font-medium text-teal hover:text-teal-ink"
        >
          {mode === 'signup' ? 'Sign in' : 'Create an account'}
        </Link>
      </p>
      <p className="mt-10 text-center text-xs leading-relaxed text-ink-3">
        Ward staff accounts are created by your ward administrator.
      </p>
    </div>
  );
}
