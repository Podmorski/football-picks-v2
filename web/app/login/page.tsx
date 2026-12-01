import type { Metadata } from 'next';
import { Activity } from 'lucide-react';

import LoginForm from './LoginForm';

export const metadata: Metadata = {
  title: 'Sign in — Football stats app',
  description: 'Sign in to Football stats app.',
};

export default function LoginPage() {
  return (
    <div className="dark fixed inset-0 z-50 overflow-y-auto bg-background text-foreground">
      <div className="flex min-h-full items-center justify-center px-4 py-10">
        <section className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 shadow-xl" aria-labelledby="login-title">
          <div className="mb-5 flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/15 text-primary">
              <Activity className="h-5 w-5" aria-hidden />
            </span>
            <div>
              <h1 id="login-title" className="text-xl font-semibold tracking-tight">Football stats app</h1>
              <p className="mt-1 text-sm text-muted-foreground">Model-based football probabilities, HT/FT markets and combination tickets.</p>
            </div>
          </div>
          <LoginForm />
          <div className="mt-6 space-y-1 border-t border-border pt-4 text-xs text-muted-foreground">
            <p>Predictions are probabilities, not certainties. 18+ BeGambleAware.org</p>
            <p>Data: football-data.co.uk</p>
          </div>
        </section>
      </div>
    </div>
  );
}
