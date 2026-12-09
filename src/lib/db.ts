import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { connection } from "next/server";
import type { AuthRequest, Determination, Draft, RequestStatus } from "./domain";

// D1 binding from wrangler.jsonc. Locally `next dev` gets a SQLite file under .wrangler/.
// connection() marks the caller as per-request, so `next build` never tries to read the database while prerendering.
async function db() {
  await connection();
  return (await getCloudflareContext({ async: true })).env.DB;
}

export type QueueRow = Pick<AuthRequest, "_id" | "recordId" | "patient" | "service" | "priority" | "submittedAt" | "status" | "coverage"> & {
  outcome?: Determination["outcome"];
};

export async function listRequests(): Promise<QueueRow[]> {
  const { results } = await (await db())
    .prepare("SELECT doc, record_id FROM auth_requests ORDER BY priority = 'urgent' DESC, submitted_at ASC")
    .all<{ doc: string; record_id: string }>();
  return results.map(({ doc, record_id }) => {
    const r = JSON.parse(doc) as AuthRequest;
    // Only what the table shows goes to the browser. The record ID comes from its indexed column, the one URLs are looked up by.
    return { _id: r._id, recordId: record_id, patient: r.patient, coverage: r.coverage, service: r.service, priority: r.priority, submittedAt: r.submittedAt, status: r.status, outcome: r.determination?.outcome };
  });
}

/** By request number (PA-1001), as people type it. */
export async function getRequest(id: string): Promise<AuthRequest | null> {
  const row = await (await db()).prepare("SELECT doc FROM auth_requests WHERE id = ?").bind(id).first<{ doc: string }>();
  return row ? (JSON.parse(row.doc) as AuthRequest) : null;
}

/** By record ID, as it appears in URLs. */
export async function getRequestByRecordId(recordId: string): Promise<AuthRequest | null> {
  const row = await (await db()).prepare("SELECT doc FROM auth_requests WHERE record_id = ?").bind(recordId).first<{ doc: string }>();
  return row ? (JSON.parse(row.doc) as AuthRequest) : null;
}

/**
 * Puts a closed request back in the queue. The old decision moves to history, nothing is deleted.
 * The WHERE on status makes it a no-op if someone else changed the request in between.
 */
export async function reopenRequest(req: AuthRequest) {
  if (req.status === "pending") return false;
  // undefined fields are dropped by JSON.stringify, so the old draft and decision leave the document.
  const doc: AuthRequest = { ...req, status: "pending", draft: undefined, determination: undefined, history: [...(req.history ?? []), req.determination ?? { status: "manual_review" }] };
  const res = await (await db())
    .prepare("UPDATE auth_requests SET status = 'pending', doc = ?1 WHERE id = ?2 AND status = ?3")
    .bind(JSON.stringify(doc), req._id, req.status)
    .run();
  return res.meta.changes === 1;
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
