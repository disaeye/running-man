import { Skeleton } from "@shared/ui/Skeleton";

export function GoalsPageSkeleton() {
  return (
    <div className="page-stack">
      <div className="flex justify-end">
        <Skeleton variant="rectangular" className="h-9 w-28" />
      </div>
      <Skeleton className="h-48 w-full rounded-lg" />
      <div className="space-y-4">
        <Skeleton className="h-40 w-full rounded-lg" />
        <Skeleton className="h-40 w-full rounded-lg" />
      </div>
    </div>
  );
}
