'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Activity, CalendarDays, Gauge, LineChart, LogOut, Menu, PanelLeftClose, PanelLeftOpen, Ticket } from 'lucide-react';

import ThemeToggle from '@/components/ThemeToggle';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';

const NAV = [
  { href: '/v3', label: 'Daily', icon: CalendarDays },
  { href: '/v3/markets', label: 'Markets', icon: LineChart },
  { href: '/v3/tickets', label: 'Tickets', icon: Ticket },
  { href: '/v3/performance', label: 'Performance', icon: Gauge },
];

function active(pathname: string, href: string): boolean {
  return href === '/v3' ? pathname === '/v3' || pathname === '/v3/' : pathname.startsWith(href);
}

function pageTitle(pathname: string): string {
  return NAV.find((item) => active(pathname, item.href))?.label ?? 'Dashboard';
}

function SignOut() {
  return (
    <form action="/api/logout/" method="post">
      <button type="submit" className="flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-sm text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
        <LogOut className="h-4 w-4" aria-hidden />
        <span>Sign out</span>
      </button>
    </form>
  );
}

function Navigation({ pathname, collapsed = false, onNavigate }: { pathname: string; collapsed?: boolean; onNavigate?: () => void }) {
  return (
    <nav aria-label="Dashboard navigation" className="space-y-1 px-2">
      {NAV.map((item) => {
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active(pathname, item.href) ? 'page' : undefined}
            title={collapsed ? item.label : undefined}
            className={cn(
              'flex min-h-10 items-center gap-2 rounded-md p-2 text-sm font-medium focus-visible:ring-2 focus-visible:ring-sidebar-ring md:min-h-8',
              active(pathname, item.href) ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground' : 'text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
              collapsed && 'justify-center px-0',
            )}
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden />
            <span className={collapsed ? 'sr-only' : ''}>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

export default function DashboardShell({ children, roundLabel }: { children: React.ReactNode; roundLabel: string }) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  return (
    <div className="flex min-h-screen bg-muted/20">
      <aside className={cn('sticky top-0 hidden h-screen shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground md:flex', collapsed ? 'w-[3rem]' : 'w-64')}>
        <div className={cn('flex h-12 items-center gap-2 border-b border-sidebar-border p-2', collapsed && 'justify-center')}>
          <Link href="/v3" className="flex items-center gap-2 rounded-md p-1.5 focus-visible:ring-2 focus-visible:ring-sidebar-ring" title="Football Picks">
            <span className="grid h-7 w-7 place-items-center rounded-md bg-blue-500/10 text-blue-600 dark:text-blue-400">
              <Activity className="h-4 w-4" aria-hidden />
            </span>
            <span className={cn('text-sm font-semibold tracking-tight', collapsed && 'sr-only')}>Football Picks</span>
          </Link>
        </div>
        <div className="flex-1 py-3"><Navigation pathname={pathname} collapsed={collapsed} /></div>
        <div className="border-t border-border p-2">
          {collapsed ? <div className="sr-only">Account</div> : <p className="px-3 pb-1 text-[10px] uppercase tracking-wide text-muted-foreground">Account</p>}
          <SignOut />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-12 shrink-0 items-center gap-1 border-b border-border bg-background/90 px-3 backdrop-blur lg:px-6">
          <Button type="button" variant="ghost" size="icon" className="hidden h-8 w-8 md:inline-flex" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} onClick={() => setCollapsed((value) => !value)}>
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </Button>
          <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
            <SheetTrigger asChild>
              <Button type="button" variant="ghost" size="icon" className="md:hidden" aria-label="Open navigation">
                <Menu className="h-5 w-5" />
              </Button>
            </SheetTrigger>
            <SheetContent title="Football Picks" description="Dashboard navigation" className="w-[18rem]">
              <Navigation pathname={pathname} onNavigate={() => setDrawerOpen(false)} />
              <div className="mt-auto border-t border-border pt-2"><SignOut /></div>
            </SheetContent>
          </Sheet>
          <div className="min-w-0">
            <h1 className="truncate text-base font-medium">{pageTitle(pathname)}</h1>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs text-muted-foreground sm:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-foreground/50" aria-hidden />
              {roundLabel || 'No round'}
            </span>
            <ThemeToggle />
          </div>
        </header>
        <main className="min-w-0 flex-1">
          <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-4 p-4 lg:gap-6 lg:p-6">{children}</div>
        </main>
      </div>
    </div>
  );
}
