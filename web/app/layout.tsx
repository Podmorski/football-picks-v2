import type { Metadata } from 'next';

import AppFrame from '@/components/AppFrame';
import { readRoundIndex } from '@/lib/data';
import './globals.css';

export const metadata: Metadata = {
  title: 'Football Picks — historical rates and best plays',
  description:
    'Counted football outcomes, calibrated probabilities and one best play per match, from football-data.co.uk results and pre-match odds.',
};

const THEME_SCRIPT = `(function(){try{var s=localStorage.getItem('theme');var d=s?s==='dark':true;if(!d)document.documentElement.classList.remove('dark');else document.documentElement.classList.add('dark');}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const rounds = readRoundIndex().rounds.filter((round) => round.picks > 0);
  const latest = [...rounds].sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-screen">
        <AppFrame roundLabel={latest?.label ?? ''}>{children}</AppFrame>
      </body>
    </html>
  );
}
