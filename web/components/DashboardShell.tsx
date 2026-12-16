'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { CalendarDays, LineChart, ListChecks, LogOut, Menu, PanelLeftClose, PanelLeftOpen, Ticket } from 'lucide-react';

import Logo from '@/components/Logo';
import ThemeToggle from '@/components/ThemeToggle';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';

const NAV = [
  { href: '/', label: 'Today', icon: CalendarDays },
  { href: '/markets', label: 'Markets', icon: LineChart },
  { href: '/tickets', label: 'Tickets', icon: Ticket },
  { href: '/rounds', label: 'History', icon: ListChecks },
];

function active(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/' || pathname === '';
  return pathname === href || pathname.startsWith(`${href}/`);
}

function pageTitle(pathname: string): string {
  return NAV.find((item) => active(pathname, item.href))?.label ?? 'Dashboard';
}

function SignOut({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <form action="/api/logout/" method="post">
      <button type="submit" className={cn("flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-sm text-[#879A91] hover:bg-sidebar-accent hover:text-white focus-visible:ring-2 focus-visible:ring-sidebar-ring", collapsed && "justify-center px-0")} title={collapsed ? "Sign out" : undefined}>
        <LogOut className="h-4 w-4" aria-hidden />
        <span className={collapsed ? "sr-only" : undefined}>Sign out</span>
      </button>
    </form>
  );
}

function Navigation({ pathname, collapsed = false, onNavigate }: { pathname: string; collapsed?: boolean; onNavigate?: () => void }) {
  const router = useRouter();

  function follow(event: React.MouseEvent, href: string) {
    if (typeof window === 'undefined') return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    const round = new URLSearchParams(window.location.search).get('round');
    if (!round) return;
    event.preventDefault();
    router.push(`${href}?round=${encodeURIComponent(round)}`);
  }

  return (
    <nav aria-label="Dashboard navigation" className="space-y-1 px-2">
      {NAV.map((item) => {
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={(event) => { onNavigate?.(); follow(event, item.href); }}
            aria-current={active(pathname, item.href) ? 'page' : undefined}
            title={collapsed ? item.label : undefined}
            className={cn(
              'flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium focus-visible:ring-2 focus-visible:ring-sidebar-ring',
              active(pathname, item.href) ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground' : 'text-[#879A91] hover:bg-sidebar-accent hover:text-white',
              collapsed && 'justify-center px-0',
            )}
          >
            <Icon className={cn('h-4 w-4 shrink-0', active(pathname, item.href) && 'text-lime')} aria-hidden />
            <span className={collapsed ? 'sr-only' : ''}>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

export default function DashboardShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  return (
    <div className="flex min-h-screen bg-background">
      <aside className={cn('sticky top-0 hidden h-screen shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground md:flex', collapsed ? 'w-16' : 'w-64')}>
        <div className={cn('flex h-16 items-center border-b border-sidebar-border px-4', collapsed && 'justify-center px-2')}>
          <Link href="/" className="rounded-xl p-1 focus-visible:ring-2 focus-visible:ring-sidebar-ring" title="Football Spark">
            <Logo collapsed={collapsed} />
          </Link>
        </div>
        <div className="flex-1 py-4">
          <p className={cn('px-5 pb-2 text-[11px] font-bold uppercase tracking-widest text-[#879A91]', collapsed && 'sr-only')}>Menu</p>
          <Navigation pathname={pathname} collapsed={collapsed} />
        </div>
        <div className="border-t border-sidebar-border p-2">
          {collapsed ? <div className="sr-only">Account</div> : <p className="px-3 pb-1 text-[10px] uppercase tracking-wide text-[#879A91]">Account</p>}
          <SignOut collapsed={collapsed} />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-3 bg-background/90 px-4 backdrop-blur lg:px-8">
          <Button type="button" variant="outline" size="icon" className="hidden h-10 w-10 rounded-xl bg-card md:inline-flex" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} onClick={() => setCollapsed((value) => !value)}>
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </Button>
          <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
            <SheetTrigger asChild>
              <Button type="button" variant="outline" size="icon" className="h-10 w-10 rounded-xl bg-card md:hidden" aria-label="Open navigation">
                <Menu className="h-5 w-5" />
              </Button>
            </SheetTrigger>
            <SheetContent title="Football Spark" description="Dashboard navigation" className="w-[18rem] border-sidebar-border bg-sidebar text-sidebar-foreground [&>div:first-child>div]:sr-only">
              <Logo />
              <p className="px-3 text-[11px] font-bold uppercase tracking-widest text-[#879A91]">Menu</p>
              <Navigation pathname={pathname} onNavigate={() => setDrawerOpen(false)} />
              <div className="mt-auto border-t border-sidebar-border pt-2"><SignOut /></div>
            </SheetContent>
          </Sheet>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-xl font-bold">{pageTitle(pathname)}</h1>
          </div>
          <ThemeToggle />
        </header>
        <main className="min-w-0 flex-1">
          <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6 p-4 lg:p-8">{children}</div>
        </main>
      </div>
    </div>
  );
}
