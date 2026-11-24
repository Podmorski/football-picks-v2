import V3Tickets from '@/components/v3/V3Tickets';
import { v3PageProps } from '@/lib/v3/rounds';

export default function V3TicketsPage() {
  const props = v3PageProps();
  return <V3Tickets defaultDate={props.defaultDate} roundOptions={props.roundOptions} />;
}
