import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApprovalForm } from "./approval-form";
import type { Draft } from "@/lib/domain";

const signDecision = vi.fn(async (...args: unknown[]) => ({ ok: true as const, args }));
const onClosed = vi.fn();
vi.mock("@/app/actions", () => ({ signDecision: (...a: unknown[]) => signDecision(...a), rejectDraft: vi.fn() }));

const draft: Draft = { outcome: "pend", criteria: [], rationale: "Prior X-ray not documented. Ask the provider for records." };

describe("ApprovalForm", () => {
  it("pre-fills the AI draft and signs it unchanged", async () => {
    render(<ApprovalForm requestId="PA-1" runId="r1" draft={draft} model="Scripted" onClosed={onClosed} />);
    expect(screen.getByRole("radio", { name: /Pend/ })).toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "Sign and submit" }));
    expect(signDecision).toHaveBeenCalledWith("PA-1", "r1", { outcome: "pend", rationale: draft.rationale });
    expect(onClosed).toHaveBeenCalledWith({ status: "signed", outcome: "pend", edited: false });
  });

  it("marks the form as edited when the reviewer changes the decision", async () => {
    render(<ApprovalForm requestId="PA-1" runId="r1" draft={draft} model="Scripted" onClosed={onClosed} />);
    await userEvent.click(screen.getByRole("radio", { name: /Approve/ }));
    expect(screen.getByText("Edited by you")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign edited decision" })).toBeInTheDocument();
  });

  it("blocks a rationale that is too short to audit", async () => {
    signDecision.mockClear();
    render(<ApprovalForm requestId="PA-1" runId="r1" draft={draft} model="Scripted" onClosed={onClosed} />);
    const box = screen.getByLabelText(/Rationale/);
    await userEvent.clear(box);
    await userEvent.type(box, "ok");
    await userEvent.click(screen.getByRole("button", { name: /Sign/ }));
    expect(await screen.findByText(/at least 20 characters/)).toBeInTheDocument();
    expect(box).toHaveAttribute("aria-invalid", "true");
    expect(signDecision).not.toHaveBeenCalled();
  });
});
