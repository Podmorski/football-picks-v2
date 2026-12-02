'use client';

import { usePathname } from 'next/navigation';

import DashboardShell from '@/components/DashboardShell';

export default function AppFrame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (pathname === '/login' || pathname === '/login/') {
    return <main className="flex min-h-screen flex-1">{children}</main>;
  }
  return <DashboardShell>{children}</DashboardShell>;
}
