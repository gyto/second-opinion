import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { AuthRequest, Determination, Draft, RequestStatus } from "./domain";

// D1 binding from wrangler.jsonc. Locally `next dev` gets a SQLite file under .wrangler/.
async function db() {
  return (await getCloudflareContext({ async: true })).env.DB;
}

export type QueueRow = Pick<AuthRequest, "_id" | "patient" | "service" | "priority" | "submittedAt" | "status" | "coverage"> & {
  outcome?: Determination["outcome"];
};

export async function listRequests(): Promise<QueueRow[]> {
  const { results } = await (await db())
    .prepare("SELECT doc FROM auth_requests ORDER BY priority = 'urgent' DESC, submitted_at ASC")
    .all<{ doc: string }>();
  return results.map(({ doc }) => {
    const r = JSON.parse(doc) as AuthRequest;
    // Only what the table shows goes to the browser.
    return { _id: r._id, patient: r.patient, coverage: r.coverage, service: r.service, priority: r.priority, submittedAt: r.submittedAt, status: r.status, outcome: r.determination?.outcome };
  });
}

export async function getRequest(id: string): Promise<AuthRequest | null> {
  const row = await (await db()).prepare("SELECT doc FROM auth_requests WHERE id = ?").bind(id).first<{ doc: string }>();
  return row ? (JSON.parse(row.doc) as AuthRequest) : null;
}

/** Writes the new status into both the column and the JSON document, only if the request is still pending. */
export async function closeRequest(id: string, status: Exclude<RequestStatus, "pending">, determination?: Determination) {
  const res = await (await db())
    .prepare(
      `UPDATE auth_requests
         SET status = ?1,
             doc = json_set(doc, '$.status', ?1, '$.determination', json(?2))
       WHERE id = ?3 AND status = 'pending'`,
    )
    .bind(status, JSON.stringify(determination ?? null), id)
    .run();
  return res.meta.changes === 1;
}

/** Saves the agent's draft on the server, so the signature step never trusts a draft sent by the browser. */
export async function saveDraft(id: string, draft: Draft & { model: string }) {
  await (await db())
    .prepare("UPDATE auth_requests SET doc = json_set(doc, '$.draft', json(?1)) WHERE id = ?2 AND status = 'pending'")
    .bind(JSON.stringify(draft), id)
    .run();
}
