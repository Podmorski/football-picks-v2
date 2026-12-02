'use client';

import { usePathname } from 'next/navigation';

import DashboardShell from '@/components/DashboardShell';
import SiteFooter from '@/components/SiteFooter';
import SiteHeader from '@/components/SiteHeader';

export default function AppFrame({ children, roundLabel }: { children: React.ReactNode; roundLabel: string }) {
  const pathname = usePathname();
  if (pathname === '/login' || pathname === '/login/') {
    return <main className="flex min-h-screen flex-1">{children}</main>;
  }
  if (pathname === '/v3' || pathname.startsWith('/v3/')) {
    return <DashboardShell roundLabel={roundLabel}>{children}</DashboardShell>;
  }
  if (
    pathname === '/'
    || pathname === '/markets' || pathname.startsWith('/markets/')
    || pathname === '/tickets' || pathname.startsWith('/tickets/')
    || pathname === '/rounds' || pathname.startsWith('/rounds/')
  ) {
    return <DashboardShell roundLabel={roundLabel}>{children}</DashboardShell>;
  }
  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-8">{children}</main>
      <SiteFooter />
    </>
  );
}
