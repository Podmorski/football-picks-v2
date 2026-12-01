'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const SECONDARY = [
  { href: '/value', label: 'Value bets' },
  { href: '/explore', label: 'Explore' },
  { href: '/rounds', label: 'Rounds' },
  { href: '/leagues', label: 'Leagues' },
  { href: '/record', label: 'Record' },
  { href: '/tickets', label: 'Legacy tickets' },
  { href: '/report', label: 'Report' },
  { href: '/how-it-works', label: 'How it works' },
];

export default function SiteFooter() {
  const pathname = usePathname();
  if (pathname === '/login' || pathname === '/login/') return null;
  return (
    <footer className="border-t border-border bg-card/40">
      <div className="mx-auto flex w-full max-w-6xl justify-center px-4 py-4 text-sm text-muted-foreground">
        <nav aria-label="Secondary" className="flex max-w-3xl flex-wrap justify-center gap-x-4 gap-y-1 text-xs">
          {SECONDARY.map((link) => (
            <Link key={link.href} href={link.href} className="inline-flex min-h-11 items-center hover:text-foreground sm:min-h-0">
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
    </footer>
  );
}
