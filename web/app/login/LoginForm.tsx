'use client';

import { useState, type FormEvent } from 'react';

import { Button } from '@/components/ui/button';
import { GENERIC_LOGIN_ERROR, SIGN_IN_NOT_CONFIGURED } from '@/lib/auth/constants';

const INPUT = 'h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime';

export default function LoginForm() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState<'idle' | 'loading' | 'invalid' | 'unconfigured'>('idle');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus('loading');
    try {
      const next = new URLSearchParams(window.location.search).get('next') ?? '/';
      const response = await fetch('/api/login/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, next }),
        cache: 'no-store',
      });
      if (response.status === 503) {
        setStatus('unconfigured');
        return;
      }
      const payload = await response.json().catch(() => ({})) as { next?: unknown };
      if (!response.ok) {
        setStatus('invalid');
        return;
      }
      window.location.assign(typeof payload.next === 'string' ? payload.next : '/');
    } catch {
      setStatus('invalid');
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <label className="grid gap-1.5 text-sm font-medium">
        Username
        <input
          className={INPUT}
          name="username"
          type="text"
          autoComplete="username"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          disabled={status === 'loading'}
        />
      </label>
      <label className="grid gap-1.5 text-sm font-medium">
        Password
        <input
          className={INPUT}
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          disabled={status === 'loading'}
        />
      </label>
      <p role="alert" aria-live="assertive" className="min-h-5 text-sm text-destructive">
        {status === 'invalid' ? GENERIC_LOGIN_ERROR : null}
        {status === 'unconfigured' ? SIGN_IN_NOT_CONFIGURED : null}
      </p>
      <Button type="submit" className="h-11 w-full rounded-xl" disabled={status === 'loading'}>
        {status === 'loading' ? 'Signing in…' : 'Sign in'}
      </Button>
    </form>
  );
}
