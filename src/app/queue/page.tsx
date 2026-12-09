import { connection } from "next/server";
import { Suspense } from "react";
import { listRequests } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { QueueTable, QueueTableSkeleton } from "@/components/queue-table";

/** Server Component. The heading renders at once; the table streams in when the database answers. */
export const metadata = { title: "Queue" };

export default async function QueuePage() {
  await requireUser();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-medium">Review queue</h1>
        <p className="text-muted-foreground mt-1 text-sm">Urgent requests first, then oldest first. Open one to see its details or review it with the assistant.</p>
      </div>
      <Suspense fallback={<QueueTableSkeleton />}>
        <Queue />
      </Suspense>
    </div>
  );
}

async function Queue() {
  await connection(); // Per request: without it, `next build` would prerender the queue and read the database at build time.
  const rows = await listRequests();
  return <QueueTable rows={rows} />;
}
