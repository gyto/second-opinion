import { z } from "zod";

/** Shared by the form (instant feedback) and the server action (the check that counts). */
export const signSchema = z.object({
  outcome: z.enum(["approve", "pend", "deny"], { message: "Choose a decision" }),
  rationale: z.string().trim().min(20, "Write at least 20 characters so the decision can be audited").max(2000),
});

export type SignInput = z.infer<typeof signSchema>;
