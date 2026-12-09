"use server";

import { redirect } from "next/navigation";
import { closeRequest, getRequest } from "@/lib/db";
import { getUser } from "@/lib/session";
import { signSchema, type SignInput } from "@/lib/sign-schema";

type Result = { error: string };

/** The reviewer signs a decision. Server Actions are public endpoints, so auth and validation happen here again. */
export async function signDecision(id: string, input: SignInput): Promise<Result> {
  const user = await getUser();
  if (!user) return { error: "Your session has ended. Sign in again." };
  const parsed = signSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const request = await getRequest(id);
  if (!request?.draft) return { error: "Run the review before signing." };
  const { model, ...draft } = request.draft;

  const closed = await closeRequest(id, "decided", {
    ...parsed.data,
    signedBy: user.name,
    signedAt: new Date().toISOString(),
    editedDraft: parsed.data.outcome !== draft.outcome || parsed.data.rationale !== draft.rationale.trim(),
    draft,
    model,
  });
  if (!closed) return { error: "Someone already closed this request." };
  redirect(`/?closed=${id}`);
}

/** The reviewer throws the draft away and takes the case over by hand. */
export async function rejectDraft(id: string): Promise<Result> {
  if (!(await getUser())) return { error: "Your session has ended. Sign in again." };
  if (!(await closeRequest(id, "manual_review"))) return { error: "Someone already closed this request." };
  redirect(`/?closed=${id}`);
}
