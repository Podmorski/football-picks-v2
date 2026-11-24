'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Activity, Menu } from 'lucide-react';
import { useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';

const NAV = [
  { href: '/v3', label: 'Daily' },
  { href: '/v3/markets', label: 'Markets' },
  { href: '/v3/tickets', label: 'Tickets' },
  { href: '/v3/performance', label: 'Performance' },
];

function isActive(pathname: string, href: string): boolean {
  return href === '/v3' ? pathname === '/v3' : pathname.startsWith(href);
}

function Navigation({ pathname, onNavigate, mobile = false }: { pathname: string; onNavigate?: () => void; mobile?: boolean }) {
  return (
    <nav aria-label={mobile ? 'V3 mobile' : 'V3 preview'} className={mobile ? 'flex flex-col gap-1' : 'flex items-center gap-1'}>
      {NAV.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          onClick={onNavigate}
          aria-current={isActive(pathname, item.href) ? 'page' : undefined}
          className={cn(
            'inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring',
            isActive(pathname, item.href) ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
          )}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

export default function V3Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  return (
    <div>
      <header className="mb-6 rounded-2xl border border-border bg-card p-3 shadow-sm">
        <div className="flex items-center gap-3">
          <Link href="/v3" className="flex items-center gap-2 rounded-lg focus-visible:ring-2 focus-visible:ring-ring">
            <span className="grid h-9 w-9 place-items-center rounded-lg bg-primary/10 text-primary">
              <Activity className="h-4 w-4" aria-hidden />
            </span>
            <span className="font-semibold tracking-tight">Football Picks V3</span>
          </Link>
          <Badge variant="secondary">Preview</Badge>
          <div className="ml-auto hidden items-center gap-3 md:flex">
            <Link href="/" className="text-xs text-muted-foreground underline-offset-4 hover:underline">Legacy v2</Link>
            <Link href="/report" className="text-xs text-muted-foreground underline-offset-4 hover:underline">Report</Link>
          </div>
          <div className="ml-auto md:hidden">
            <Sheet open={open} onOpenChange={setOpen}>
              <SheetTrigger asChild>
                <button type="button" aria-label="Open V3 menu" className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
                  <Menu className="h-5 w-5" aria-hidden />
                </button>
              </SheetTrigger>
              <SheetContent title="Football Picks V3" description="Preview navigation">
                <Navigation pathname={pathname} mobile onNavigate={() => setOpen(false)} />
                <div className="mt-3 flex flex-col gap-2 border-t border-border pt-4 text-sm">
                  <Link href="/" onClick={() => setOpen(false)} className="flex min-h-11 items-center rounded-lg px-3 text-muted-foreground hover:bg-accent">Legacy v2</Link>
                  <Link href="/report" onClick={() => setOpen(false)} className="flex min-h-11 items-center rounded-lg px-3 text-muted-foreground hover:bg-accent">Report</Link>
                </div>
              </SheetContent>
            </Sheet>
          </div>
        </div>
        <div className="mt-3 hidden border-t border-border pt-2 md:block">
          <Navigation pathname={pathname} />
        </div>
      </header>
      {children}
    </div>
  );
}
