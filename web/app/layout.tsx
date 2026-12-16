import type { Metadata } from 'next';
import { Plus_Jakarta_Sans } from 'next/font/google';

import AppFrame from '@/components/AppFrame';
import './globals.css';

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-jakarta',
});

export const metadata: Metadata = {
  title: 'Football Spark',
  description: 'Private football bet rankings: Focus 20, markets, tickets and history.',
};

const THEME_SCRIPT = `(function(){try{var s=localStorage.getItem('theme');var d=s==='dark';if(!d)document.documentElement.classList.remove('dark');else document.documentElement.classList.add('dark');}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={jakarta.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-screen">
        <AppFrame>{children}</AppFrame>
      </body>
    </html>
  );
}
