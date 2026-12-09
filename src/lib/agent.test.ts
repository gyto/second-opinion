import { describe, expect, it, vi } from "vitest";
import { runReview } from "./agent";
import type { AuthRequest } from "./domain";
import { encodeEvent, readEvents, type AgentEvent } from "./events";
import { reviewReducer, type ReviewState } from "./review-state";

vi.mock("@opennextjs/cloudflare", () => ({ getCloudflareContext: vi.fn() }));

const kneeMri = (facts: AuthRequest["facts"]): AuthRequest => ({
  _id: "PA-1",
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
  return e?.type === "CUSTOM" ? e.value.draft : undefined;
};

describe("runReview", () => {
  it("runs four tools in order and stops for a signature", async () => {
    const events = await collect(kneeMri({ conservativeTherapyWeeks: 8, priorImaging: true }));
    expect(events.filter((e) => e.type === "TOOL_CALL_START").map((e) => e.type === "TOOL_CALL_START" && e.toolCallName)).toEqual([
      "get_request",
      "get_coverage_policy",
      "check_criteria",
      "draft_determination",
    ]);
    expect(events.at(-2)?.type).toBe("CUSTOM");
    expect(events.at(-1)?.type).toBe("RUN_FINISHED");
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
    expect(custom?.type === "CUSTOM" && custom.value.model).toBe("Scripted (model unavailable)");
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

describe("reviewReducer", () => {
  it("turns a full run into a draft waiting for signature", async () => {
    const events = await collect(kneeMri({ conservativeTherapyWeeks: 8, priorImaging: true }));
    const state = events.reduce<ReviewState>((s, event) => reviewReducer(s, { type: "event", event }), reviewReducer({ phase: "idle" }, { type: "start" }));
    expect(state.phase).toBe("awaiting_signature");
    if (state.phase !== "awaiting_signature") return;
    expect(state.steps).toHaveLength(4);
    expect(state.steps.every((s) => s.result)).toBe(true);
    expect(state.text.trim()).toBe(state.draft.rationale);
  });
});
