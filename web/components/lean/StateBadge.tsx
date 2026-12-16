import { cn } from '@/lib/utils';

const STYLES: Record<string, string> = {
  settled: 'bg-[#DCFCE7] text-[#166534] dark:bg-success/25 dark:text-[#86EFAC]',
  settling: 'bg-[#FFEDD5] text-[#9A3412] dark:bg-warning/25 dark:text-[#FED7AA]',
  active: 'bg-lime text-forest',
  frozen: 'bg-[#E9EFEF] text-[#46584F] dark:bg-[#46584F] dark:text-[#E9EFEF]',
  missed: 'bg-[#E9EFEF] text-[#46584F] dark:bg-[#46584F] dark:text-[#E9EFEF]',
  unfrozen: 'bg-[#E9EFEF] text-[#46584F] dark:bg-[#46584F] dark:text-[#E9EFEF]',
};

export default function StateBadge({ state }: { state: string }) {
  return <span className={cn('inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium', STYLES[state] ?? STYLES.frozen)}>{state}</span>;
}
