import { Asterisk } from 'lucide-react';

import { cn } from '@/lib/utils';

export default function Logo({ collapsed = false, className, size = 'sm' }: { collapsed?: boolean; className?: string; size?: 'sm' | 'lg' }) {
  return (
    <span className={cn('inline-flex items-center gap-2 font-bold tracking-tight', size === 'lg' ? 'text-2xl' : 'text-base', className)}>
      <Asterisk className={cn('shrink-0 text-lime', size === 'lg' ? 'h-9 w-9' : 'h-6 w-6')} strokeWidth={3} aria-hidden />
      <span className={collapsed ? 'sr-only' : undefined}>Football Spark</span>
    </span>
  );
}
