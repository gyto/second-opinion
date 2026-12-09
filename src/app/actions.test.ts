import { describe, expect, it, vi } from "vitest";
import type { AuthRequest } from "@/lib/domain";

const closeRequest = vi.fn(async () => true);
let stored: Partial<AuthRequest> = {};
vi.mock("@/lib/db", () => ({ getRequest: async () => stored, closeRequest: (...a: unknown[]) => closeRequest(...(a as [])) }));
vi.mock("@/lib/session", () => ({ getUser: async () => ({ name: "Dana Lee", demo: false }) }));
const { signDecision } = await import("./actions");

const rationale = "Prior X-ray not documented. Ask the provider for records.";
stored = { draft: { outcome: "pend", criteria: [], rationale, model: "Scripted", runId: "run-b" } };

describe("signDecision", () => {
  it("refuses when a newer run replaced the draft the reviewer saw", async () => {
    expect(await signDecision("PA-1", "run-a", { outcome: "pend", rationale })).toEqual({ ok: false, error: expect.stringMatching(/newer draft/) });
    expect(closeRequest).not.toHaveBeenCalled();
  });

  it("records the draft the reviewer saw, unedited", async () => {
    expect(await signDecision("PA-1", "run-b", { outcome: "pend", rationale })).toEqual({ ok: true });
    expect(closeRequest).toHaveBeenCalledWith("PA-1", "decided", expect.objectContaining({ signedBy: "Dana Lee", editedDraft: false, model: "Scripted", draft: { outcome: "pend", criteria: [], rationale } }));
  });
});
