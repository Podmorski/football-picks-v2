import PerformanceOverview from '@/components/v3/PerformanceOverview';
import { v3PageProps } from '@/lib/v3/rounds';
import {
  readBestBetsRecord,
  readDailyBestRecord,
  readDataHealth,
  readPreregistration,
  readProposalRecord,
  readTypeBacktest,
} from '@/lib/data';

export default function V3PerformancePage() {
  const props = v3PageProps();
  return (
    <PerformanceOverview
      daily={readDailyBestRecord()}
      proposalRecord={readProposalRecord()}
      health={readDataHealth()}
      preregistration={readPreregistration()}
      legacy={readBestBetsRecord()}
      typeBacktest={readTypeBacktest()}
      todayDate={props.todayDate}
      roundOptions={props.roundOptions}
    />
  );
}
