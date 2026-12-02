import { Badge } from '@/components/ui/badge';
const VARIANTS: Record<string, 'success' | 'warning' | 'secondary' | 'outline' | 'default'> = {
  settled: 'success',
  settling: 'warning',
  active: 'default',
  frozen: 'secondary',
  missed: 'outline',
  unfrozen: 'outline',
};

export default function StateBadge({ state }: { state: string }) {
  return <Badge variant={VARIANTS[state] ?? 'outline'}>{state}</Badge>;
}
