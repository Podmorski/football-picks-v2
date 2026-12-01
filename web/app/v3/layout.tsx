import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Football Picks V3',
  description: 'Core football recommendations, market inspection and ticket construction.',
};

export default function V3Layout({ children }: { children: React.ReactNode }) {
  return children;
}
