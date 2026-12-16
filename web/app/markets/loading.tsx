import { Card, CardContent, CardHeader } from '@/components/ui/card';
import Skeleton, { SkeletonRows } from '@/components/lean/Skeleton';

export default function MarketsLoading() {
  return (
    <div className="space-y-6" role="status" aria-live="polite">
      <span className="sr-only">Loading markets.</span>
      <div className="space-y-1">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-4 w-64" />
      </div>
      <Card className="gap-3 py-4">
        <CardContent className="grid gap-3 px-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-10 w-full" />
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
