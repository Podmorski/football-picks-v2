import type { Metadata } from 'next';

import V3Shell from '@/components/v3/V3Shell';

export const metadata: Metadata = {
  title: 'Football Picks V3 — preview',
  description: 'An isolated preview of core football recommendations, market inspection and ticket construction.',
};

export default function V3Layout({ children }: { children: React.ReactNode }) {
  return <V3Shell>{children}</V3Shell>;
}
