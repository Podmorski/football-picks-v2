'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Activity, Menu } from 'lucide-react';

import ThemeToggle from '@/components/ThemeToggle';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';

const NAV = [
  { href: '/v3', label: 'Daily' },
  { href: '/v3/markets', label: 'Markets' },
  { href: '/v3/tickets', label: 'Tickets' },
  { href: '/v3/performance', label: 'Performance' },
];

function active(pathname: string, href: string): boolean {
  return href === '/v3' ? pathname === '/v3' || pathname === '/v3/' : pathname.startsWith(href);
}

export default function V3Header({ pathname }: { pathname: string }) {
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/90 backdrop-blur">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-2 px-4">
        <Link href="/v3" className="flex items-center gap-2 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-primary/15 text-primary">
            <Activity className="h-4 w-4" aria-hidden />
          </span>
          <span className="text-sm font-semibold tracking-tight">Football Picks V3</span>
        </Link>

        <nav aria-label="V3 primary" className="ml-3 hidden items-center gap-1 md:flex">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active(pathname, item.href) ? 'page' : undefined}
              className={cn(
                'inline-flex min-h-9 items-center rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                active(pathname, item.href)
                  ? 'bg-primary/10 text-primary'
                  : 'text-muted-foreground hover:bg-accent hover:text-foreground',
              )}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-1">
          <ThemeToggle />
          <form action="/api/logout/" method="post" className="hidden md:block">
            <button type="submit" className="inline-flex min-h-9 items-center rounded-lg px-3 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">Sign out</button>
          </form>
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <button
                type="button"
                aria-label="Open V3 menu"
                className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:hidden"
              >
                <Menu className="h-5 w-5" aria-hidden />
              </button>
            </SheetTrigger>
            <SheetContent title="Football Picks V3" description="V3 navigation">
              <nav aria-label="V3 mobile" className="flex flex-col gap-1">
                {NAV.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setOpen(false)}
                    aria-current={active(pathname, item.href) ? 'page' : undefined}
                    className={cn(
                      'flex min-h-11 items-center rounded-lg px-3 text-base font-medium',
                      active(pathname, item.href)
                        ? 'bg-primary/10 text-primary'
                        : 'text-foreground hover:bg-accent',
                    )}
                  >
                    {item.label}
                  </Link>
                ))}
                <form action="/api/logout/" method="post" className="mt-2 border-t border-border pt-3">
                  <button type="submit" className="flex min-h-11 w-full items-center rounded-lg px-3 text-sm text-muted-foreground hover:bg-accent hover:text-foreground">Sign out</button>
                </form>
              </nav>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}
