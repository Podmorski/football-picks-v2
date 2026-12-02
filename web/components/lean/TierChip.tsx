import { cn } from '@/lib/utils';

const TIER_STYLES: Record<string, string> = {
  Solid: 'border-success/30 bg-success/10 text-success',
  Value: 'border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300',
  Upside: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
};

export default function TierChip({ tier, className }: { tier: string; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium',
        TIER_STYLES[tier] ?? 'border-border bg-muted text-muted-foreground',
        className,
      )}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
      {tier}
    </span>
  );
}
