import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';

function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

export default function ChanceBar({
  value,
  indicatorClassName,
  className,
}: {
  value: number;
  indicatorClassName?: string;
  className?: string;
}) {
  return (
    <div className={cn('flex min-w-24 items-center gap-2', className)}>
      <span className="tabular-nums w-12 text-right text-sm">{pct(value)}</span>
      <Progress
        value={value * 100}
        className="h-2 w-14 shrink-0 rounded-full bg-muted sm:w-16"
        indicatorClassName={cn('rounded-full bg-lime', indicatorClassName)}
        aria-label={`Chance ${pct(value)}`}
      />
    </div>
  );
}
