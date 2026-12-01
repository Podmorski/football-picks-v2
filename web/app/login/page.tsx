import type { Metadata } from 'next';
import { Activity } from 'lucide-react';

import LoginForm from './LoginForm';

export const metadata: Metadata = {
  title: 'Sign in — Football stats app',
  description: 'Sign in to Football stats app.',
};

export default function LoginPage() {
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-muted/40 text-foreground">
      <div className="flex min-h-full items-center justify-center px-4 py-10">
        <section className="w-full max-w-sm rounded-xl border border-border bg-card p-6 shadow-sm" aria-labelledby="login-title">
          <div className="mb-5 flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
              <Activity className="h-5 w-5" aria-hidden />
            </span>
            <h1 id="login-title" className="text-xl font-semibold tracking-tight">Football stats app</h1>
          </div>
          <LoginForm />
        </section>
      </div>
    </div>
  );
}
