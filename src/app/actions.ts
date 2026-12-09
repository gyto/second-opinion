"use server";

import { closeRequest, getRequest } from "@/lib/db";
import { getUser } from "@/lib/session";
import { signSchema, type SignInput } from "@/lib/sign-schema";

type Result = { ok: true } | { ok: false; error: string };
const fail = (error: string): Result => ({ ok: false, error });

/** The reviewer signs a decision. Server Actions are public endpoints, so auth and validation happen here again. */
export async function signDecision(id: string, input: SignInput): Promise<Result> {
  const user = await getUser();
  if (!user) return fail("Your session has ended. Sign in again.");
  const parsed = signSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);

  const request = await getRequest(id);
  if (!request?.draft) return fail("Run the review before signing.");
  const { model, ...draft } = request.draft;

  const closed = await closeRequest(id, "decided", {
    ...parsed.data,
    signedBy: user.name,
    signedAt: new Date().toISOString(),
    editedDraft: parsed.data.outcome !== draft.outcome || parsed.data.rationale !== draft.rationale.trim(),
    draft,
    model,
  });
  return closed ? { ok: true } : fail("Someone already closed this request.");
}

/** The reviewer throws the draft away and takes the case over by hand. */
export async function rejectDraft(id: string): Promise<Result> {
  if (!(await getUser())) return fail("Your session has ended. Sign in again.");
  return (await closeRequest(id, "manual_review")) ? { ok: true } : fail("Someone already closed this request.");
}
