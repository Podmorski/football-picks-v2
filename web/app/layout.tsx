import type { Metadata } from 'next';

import AppFrame from '@/components/AppFrame';
import './globals.css';

export const metadata: Metadata = {
  title: 'Football Picks — historical rates and best plays',
  description:
    'Counted football outcomes, calibrated probabilities and one best play per match, from football-data.co.uk results and pre-match odds.',
};

const THEME_SCRIPT = `(function(){try{var s=localStorage.getItem('theme');var d=s==='dark';if(!d)document.documentElement.classList.remove('dark');else document.documentElement.classList.add('dark');}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-screen">
        <AppFrame>{children}</AppFrame>
      </body>
    </html>
  );
}
