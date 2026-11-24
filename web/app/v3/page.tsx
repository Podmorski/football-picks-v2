import V3Daily from '@/components/v3/V3Daily';
import { v3PageProps } from '@/lib/v3/rounds';

export default function V3DailyPage() {
  return <V3Daily {...v3PageProps()} />;
}
