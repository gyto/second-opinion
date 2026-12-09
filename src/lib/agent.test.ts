import { describe, expect, it, vi } from "vitest";
import { runReview } from "./agent";
import type { AuthRequest } from "./domain";
import { encodeEvent, readEvents, type AgentEvent } from "./events";
import { matchRequests, respond, type AssistantDeps } from "./assistant";
import { chatReducer, initialChat, openApproval, toMessages } from "./chat-state";
import type { QueueRow } from "./db";

vi.mock("@opennextjs/cloudflare", () => ({ getCloudflareContext: vi.fn() }));

const kneeMri = (facts: AuthRequest["facts"]): AuthRequest => ({
  _id: "PA-1001",
  recordId: "rec-1",
  patient: { resourceType: "Patient", id: "pt-1", name: [{ given: ["Test"], family: "Patient" }], gender: "female", birthDate: "1980-01-01" },
  coverage: { resourceType: "Coverage", subscriberId: "M1", payor: "Plan", plan: "PPO" },
  service: { system: "cpt", code: "73721", display: "MRI knee without contrast" },
  diagnosis: { system: "icd", code: "M25.561", display: "Pain in right knee" },
  requestedBy: "Dr. Test",
  priority: "routine",
  submittedAt: "2026-12-01T00:00:00Z",
  facts,
  status: "pending",
});

const collect = async (req: AuthRequest, writer: Parameters<typeof runReview>[1]["writer"] = null) => {
  const events: AgentEvent[] = [];
  for await (const e of runReview(req, { writer, stepDelayMs: 0, runId: "r1" })) events.push(e);
  return events;
};
const draftOf = (events: AgentEvent[]) => {
  const e = events.find((x) => x.type === "CUSTOM");
  return e?.type === "CUSTOM" && e.name === "approval_required" ? e.value.draft : undefined;
};

describe("runReview", () => {
  it("runs four tools in order and ends by asking for a signature", async () => {
    const events = await collect(kneeMri({ conservativeTherapyWeeks: 8, priorImaging: true }));
    expect(events.filter((e) => e.type === "TOOL_CALL_START").map((e) => e.type === "TOOL_CALL_START" && e.toolCallName)).toEqual([
      "get_request",
      "get_coverage_policy",
      "check_criteria",
      "draft_determination",
    ]);
    expect(events.at(-1)?.type).toBe("CUSTOM");
    expect(draftOf(events)?.outcome).toBe("approve");
  });

  it("pends when a criterion is undocumented, before judging the rest", async () => {
    expect(draftOf(await collect(kneeMri({ conservativeTherapyWeeks: 2 })))?.outcome).toBe("pend");
  });

  it("drafts a denial only when everything is documented", async () => {
    expect(draftOf(await collect(kneeMri({ conservativeTherapyWeeks: 2, priorImaging: true })))?.outcome).toBe("deny");
  });

  it("red flags waive the waiting period", async () => {
    expect(draftOf(await collect(kneeMri({ conservativeTherapyWeeks: 1, redFlags: true, priorImaging: true })))?.outcome).toBe("approve");
  });

  it("falls back to the template text when the model is down", async () => {
    const broken = { model: "broken", write: async function* (): AsyncGenerator<string> { throw new Error("offline"); } };
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const events = await collect(kneeMri({ conservativeTherapyWeeks: 8, priorImaging: true }), broken);
    const custom = events.find((e) => e.type === "CUSTOM");
    expect(custom?.type === "CUSTOM" && custom.name === "approval_required" && custom.value.model).toBe("Scripted (model unavailable)");
    expect(draftOf(events)?.rationale).toMatch(/Recommend approval/);
  });
});

describe("SSE round trip", () => {
  it("parses frames even when the network splits them mid-frame", async () => {
    const events: AgentEvent[] = [
      { type: "RUN_STARTED", threadId: "t", runId: "r" },
      { type: "TEXT_MESSAGE_CONTENT", messageId: "m", delta: "héllo\nworld" },
    ];
    const bytes = new TextEncoder().encode(events.map(encodeEvent).join(""));
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7)); // splits the é in half too
        c.close();
      },
    });
    const out: AgentEvent[] = [];
    for await (const e of readEvents(body)) out.push(e);
    expect(out).toEqual(events);
  });
});

describe("assistant turn + chat reducer", () => {
  const pending = kneeMri({ conservativeTherapyWeeks: 8, priorImaging: true });
  const signed: AuthRequest = {
    ...pending,
    _id: "PA-1003",
    status: "decided",
    determination: { outcome: "deny", rationale: "Prior X-ray is missing from the records sent.", signedBy: "Dana Lee", signedAt: "2026-12-08T00:00:00Z", editedDraft: true, model: "Scripted", draft: { outcome: "pend", criteria: [], rationale: "x" } },
  };
  const reopenRequest = vi.fn(async () => true);
  const deps: AssistantDeps = {
    getRequest: async (id) => (id === pending._id ? pending : id === "PA-1002" ? { ...pending, _id: id, status: "manual_review" } : id === signed._id ? signed : null),
    listRequests: async () => [pending as QueueRow],
    reopenRequest,
    writer: null,
    stepDelayMs: 0,
  };
  const turn = async (text: string) => {
    const out: AgentEvent[] = [];
    for await (const e of respond({ threadId: "t", runId: "r", messages: [{ id: "u", role: "user", content: text }] }, deps)) out.push(e);
    return out;
  };
  const say = (events: AgentEvent[]) => events.flatMap((e) => (e.type === "TEXT_MESSAGE_CONTENT" ? [e.delta] : [])).join("");

  it("reviews a request named by ID, and the chat ends on an open sign-off card", async () => {
    const events = await turn("please review pa-1001");
    expect(events[0].type).toBe("RUN_STARTED");
    expect(events.at(-1)?.type).toBe("RUN_FINISHED");
    const state = events.reduce((s, event) => chatReducer(s, { type: "event", event }), chatReducer(initialChat, { type: "send", id: "u", text: "review" }));
    expect(state.running).toBe(false);
    expect(state.items.filter((i) => i.kind === "tool")).toHaveLength(4);
    expect(openApproval(state)?.requestId).toBe("PA-1001");
    expect(toMessages(state).map((m) => m.role)).toEqual(["user", "assistant", "assistant"]);
  });

  it("regenerating replaces the open card, so only the newest draft can be signed", async () => {
    const run = (s: ReturnType<typeof chatReducer>, events: AgentEvent[]) => events.reduce((st, event) => chatReducer(st, { type: "event", event }), s);
    let state = run(initialChat, await turn("review PA-1001"));
    state = run(state, await turn("Regenerate the draft for PA-1001"));
    const cards = state.items.filter((i) => i.kind === "approval");
    expect(cards.map((c) => c.kind === "approval" && c.status)).toEqual(["replaced", "open"]);
  });

  it("'next' picks the first pending request", async () => {
    expect(say(await turn("next urgent one"))).toMatch(/Reviewing PA-1001/);
  });

  it("lists the queue as a tool result", async () => {
    const events = await turn("show the queue");
    expect(events.some((e) => e.type === "TOOL_CALL_START" && e.toolCallName === "list_queue")).toBe(true);
  });

  it("refuses closed or unknown requests, and explains itself otherwise", async () => {
    expect(say(await turn("review PA-1002"))).toMatch(/manual review without an AI decision/);
    expect(say(await turn("review PA-9999"))).toMatch(/can't find/);
    const hello = await turn("hello");
    expect(say(hello)).toMatch(/I didn't understand that/);
    expect(hello.some((e) => e.type === "CUSTOM" && e.name === "suggestions" && e.value.options.every((o) => o.hint))).toBe(true);
    expect(say(await turn("help"))).toMatch(/^Here is what I understand/);
  });

  it("offers next steps for a signed decision, and acts on them", async () => {
    const optionsOf = (events: AgentEvent[]) =>
      events.flatMap((e) => (e.type === "CUSTOM" && e.name === "suggestions" ? e.value.options.map((o) => o.label) : []));
    expect(optionsOf(await turn("Tell me about PA-1003"))).toEqual(["Explain the decision", "Draft a letter to the provider", "Reopen PA-1003"]);
    expect(say(await turn("Explain the decision on PA-1003"))).toMatch(/Dana Lee signed "Deny/);
    expect(say(await turn("Draft a letter to the provider for PA-1003"))).toMatch(/Dear Dr\. Test/);
    expect(say(await turn("Reopen PA-1003"))).toMatch(/back in the queue/);
    expect(reopenRequest).toHaveBeenCalledWith(signed);
  });
});

describe("search", () => {
  const row = (given: string, family: string, service: string) =>
    ({ _id: `PA-${given}`, patient: { name: [{ given: [given], family }] }, service: { display: service }, coverage: { payor: "Prairie Mutual" } }) as unknown as QueueRow;
  const rows = [row("Victor", "Kowalski", "MRI knee without contrast"), row("José", "Patel", "Total knee arthroplasty"), row("Maria", "Silva", "Coronary CT angiography")];

  it("finds names with a typo, accents and partial words", () => {
    expect(matchRequests(rows, "viktor").map((r) => r._id)).toEqual(["PA-Victor"]);
    expect(matchRequests(rows, "jose").map((r) => r._id)).toEqual(["PA-José"]);
    expect(matchRequests(rows, "knee").length).toBe(2);
    expect(matchRequests(rows, "knee mri").map((r) => r._id)).toEqual(["PA-Victor"]);
    expect(matchRequests(rows, "bob")).toEqual([]);
  });
});
