import V3Markets from '@/components/v3/V3Markets';
import { v3PageProps } from '@/lib/v3/rounds';

export default function V3MarketsPage() {
  return <V3Markets {...v3PageProps()} />;
}
