import { Suspense } from "react";
import { listRequests } from "@/lib/db";
import { QueueTable } from "@/components/queue-table";
import { Skeleton } from "@/components/ui/skeleton";

/** Server Component. The heading renders at once; the table streams in when the database answers. */
export default async function QueuePage({ searchParams }: PageProps<"/">) {
  const { closed } = await searchParams;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Review queue</h1>
        <p className="text-muted-foreground mt-1 text-sm">Urgent requests first, then oldest first. Open one to start an AI-assisted review.</p>
      </div>
      {typeof closed === "string" && (
        <p role="status" className="rounded-md border border-success/30 bg-success/10 px-3 py-2 text-sm text-success">
          {closed} was closed and its decision saved.
        </p>
      )}
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <Queue />
      </Suspense>
    </div>
  );
}

async function Queue() {
  const rows = await listRequests();
  return <QueueTable rows={rows} />;
}
