import { Suspense } from "react";
import { listRequests } from "@/lib/db";
import { QueueTable } from "@/components/queue-table";
import { Skeleton } from "@/components/ui/skeleton";

/** Server Component. The heading renders at once; the table streams in when the database answers. */
export const metadata = { title: "Queue" };

export default function QueuePage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Review queue</h1>
        <p className="text-muted-foreground mt-1 text-sm">Urgent requests first, then oldest first. Open one to see its details or review it with the assistant.</p>
      </div>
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
