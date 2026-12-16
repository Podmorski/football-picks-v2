import type { Metadata } from 'next';
import { Asterisk } from 'lucide-react';

import Logo from '@/components/Logo';
import LoginForm from './LoginForm';

export const metadata: Metadata = {
  title: 'Sign in — Football Spark',
  description: 'Sign in to Football Spark.',
};

export default function LoginPage() {
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-background text-foreground">
      <div className="flex min-h-full flex-col md:flex-row">
        <div className="relative hidden min-h-screen flex-1 flex-col justify-between overflow-hidden bg-forest p-12 text-white md:flex">
          <Logo size="lg" className="relative z-10" />
          <p className="relative z-10 max-w-md text-4xl font-bold leading-tight tracking-tight lg:text-5xl">Smarter picks, one round at a time.</p>
          <div aria-hidden className="pointer-events-none absolute -bottom-32 -right-32 h-[32rem] w-[32rem] rounded-full bg-lime/10 blur-3xl" />
          <Asterisk aria-hidden className="pointer-events-none absolute -bottom-12 -right-12 h-96 w-96 text-lime/10" strokeWidth={1} />
          <div />
        </div>
        <div className="flex flex-1 items-center justify-center px-4 py-10">
          <div className="w-full max-w-sm">
            <Logo size="lg" className="mb-6 md:hidden" />
            <section className="rounded-2xl border border-border bg-card p-6 shadow-[0_10px_30px_rgba(11,19,15,0.04)] sm:p-8" aria-labelledby="login-title">
              <h1 id="login-title" className="sr-only">Football Spark</h1>
              <LoginForm />
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
