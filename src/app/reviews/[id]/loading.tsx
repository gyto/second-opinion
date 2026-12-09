import { Skeleton } from "@/components/ui/skeleton";

/** Shown instantly on navigation while the page's server work runs (Next.js wraps the page in Suspense). */
export default function Loading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading request">
      <Skeleton className="h-8 w-48" />
      <div className="grid gap-6 lg:grid-cols-[2fr_3fr]">
        <Skeleton className="h-80" />
        <Skeleton className="h-80" />
      </div>
    </div>
  );
}
