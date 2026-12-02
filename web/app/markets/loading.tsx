import { Card, CardContent, CardHeader } from '@/components/ui/card';
import Skeleton, { SkeletonRows } from '@/components/lean/Skeleton';

export default function MarketsLoading() {
  return (
    <div className="space-y-4" role="status" aria-live="polite">
      <span className="sr-only">Loading markets.</span>
      <div className="space-y-1">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-4 w-64" />
      </div>
      <Card className="gap-3 py-4">
        <CardContent className="grid gap-3 px-4 sm:grid-cols-2 xl:grid-cols-5">
          {Array.from({ length: 5 }, (_, index) => (
            <Skeleton key={index} className="h-11 w-full sm:h-9" />
          ))}
        </CardContent>
      </Card>
      <Card className="gap-3 py-4">
        <CardHeader className="px-4"><Skeleton className="h-4 w-32" /></CardHeader>
        <CardContent className="space-y-3 px-4">
          <SkeletonRows rows={8} />
        </CardContent>
      </Card>
    </div>
  );
}
