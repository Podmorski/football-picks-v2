import PerformanceOverview from '@/components/v3/PerformanceOverview';
import {
  readBestBetsRecord,
  readDailyBestRecord,
  readDataHealth,
  readPreregistration,
  readProposalRecord,
  readTypeBacktest,
} from '@/lib/data';

export default function V3PerformancePage() {
  return (
    <PerformanceOverview
      daily={readDailyBestRecord()}
      proposalRecord={readProposalRecord()}
      health={readDataHealth()}
      preregistration={readPreregistration()}
      legacy={readBestBetsRecord()}
      typeBacktest={readTypeBacktest()}
      todayDate={new Date().toISOString().slice(0, 10)}
    />
  );
}
