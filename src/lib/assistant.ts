import { runReview, say, toolCaller } from "./agent";
import { scripted } from "./llm";
import { patientName, type AuthRequest } from "./domain";
import type { AgentEvent, RunAgentInput } from "./events";
import type { QueueRow } from "./db";
import { OUTCOME_LABEL, STATUS_LABEL } from "./labels";
import type { Writer } from "./llm";

export type AssistantDeps = {
  getRequest(id: string): Promise<AuthRequest | null>;
  listRequests(): Promise<QueueRow[]>;
  reopenRequest(req: AuthRequest): Promise<boolean>;
  writer: Writer | null;
  stepDelayMs?: number;
};

export const HELP =
  'I review prior-authorization requests and draft a decision for you to sign. Try "show the queue", "review the next urgent request", or "review PA-1003".';

/**
 * One assistant turn. Reads the user's last message and decides what to do.
 * shortcut: intent comes from keywords and the request ID, not from the model; let the model choose tools once one with reliable tool calling is the default.
 */
export async function* respond(input: RunAgentInput, deps: AssistantDeps): AsyncGenerator<AgentEvent> {
  const { threadId, runId } = input;
  const delay = deps.stepDelayMs ?? 400;
  const text = input.messages.findLast((m) => m.role === "user")?.content.trim() ?? "";
  yield { type: "RUN_STARTED", threadId, runId };

  const idMatch = text.match(/\bPA-?(\d{4})\b/i);
  if (idMatch) {
    const id = `PA-${idMatch[1]}`;
    const req = await deps.getRequest(id);
    if (!req) yield* say(runId, `I can't find ${id}.`);
    else if (req.status === "pending") yield* review(req);
    else if (/\breopen\b/i.test(text)) yield* reopen(req);
    else if (/\bletter\b/i.test(text)) yield* letter(req);
    else if (/\b(explain|why)\b/i.test(text)) yield* explain(req);
    else yield* aboutClosed(req);
  } else if (/\b(next|urgent|start|begin)\b/i.test(text)) {
    const next = (await deps.listRequests()).find((r) => r.status === "pending");
    const req = next && (await deps.getRequest(next._id));
    if (req) yield* review(req);
    else yield* say(runId, "The queue is empty. Every request has been closed.");
  } else if (/\b(queue|list|pending|show|waiting)\b/i.test(text)) {
    let pending: QueueRow[] = [];
    yield* toolCaller(runId, delay)("list_queue", { status: "pending", limit: 8 }, async () => {
      pending = (await deps.listRequests()).filter((r) => r.status === "pending");
      return pending.slice(0, 8).map((r) => ({ id: r._id, patient: patientName(r.patient), service: r.service.display, priority: r.priority }));
    });
    yield* say(runId, pending.length ? `${pending.length} requests are waiting. Here are the first ${Math.min(8, pending.length)}, urgent first. Pick one and I'll review it.` : "Nothing is waiting.");
  } else {
    yield* say(runId, HELP);
  }

  yield { type: "RUN_FINISHED", threadId, runId };

  async function* review(req: AuthRequest): AsyncGenerator<AgentEvent> {
    yield* say(runId, `Reviewing ${req._id}: ${req.service.display} for ${patientName(req.patient)}.`);
    yield* runReview(req, { writer: deps.writer, stepDelayMs: delay, runId });
  }

  function* options(...opts: { label: string; prompt: string }[]): Generator<AgentEvent> {
    yield { type: "CUSTOM", name: "suggestions", value: { options: opts } };
  }

  /** A closed request: say where it stands, then offer what can be done next. */
  async function* aboutClosed(req: AuthRequest): AsyncGenerator<AgentEvent> {
    const d = req.determination;
    yield* say(
      runId,
      d
        ? `${req._id} (${req.service.display} for ${patientName(req.patient)}) was signed by ${d.signedBy}: ${OUTCOME_LABEL[d.outcome]}.${d.editedDraft ? " The reviewer changed the AI draft before signing." : ""} What would you like to do?`
        : `${req._id} (${req.service.display} for ${patientName(req.patient)}) was sent to ${STATUS_LABEL[req.status].toLowerCase()} without an AI decision. What would you like to do?`,
    );
    yield* options(
      ...(d ? [{ label: "Explain the decision", prompt: `Explain the decision on ${req._id}` }] : []),
      ...(d && d.outcome !== "approve" ? [{ label: "Draft a letter to the provider", prompt: `Draft a letter to the provider for ${req._id}` }] : []),
      { label: `Reopen ${req._id}`, prompt: `Reopen ${req._id}` },
    );
  }

  async function* explain(req: AuthRequest): AsyncGenerator<AgentEvent> {
    const d = req.determination;
    if (!d) return yield* aboutClosed(req);
    const lines = d.draft.criteria.map((c) => `${c.text}: ${c.result === "met" ? "met" : c.result === "not_met" ? "not met" : "missing"} (${c.evidence})`);
    yield* say(runId, `Criteria checked: ${lines.join("; ")}. The AI suggested "${OUTCOME_LABEL[d.draft.outcome]}" and ${d.signedBy} signed "${OUTCOME_LABEL[d.outcome]}" with this rationale: ${d.rationale}`);
    yield* options({ label: `Reopen ${req._id}`, prompt: `Reopen ${req._id}` });
  }

  async function* reopen(req: AuthRequest): AsyncGenerator<AgentEvent> {
    const ok = await deps.reopenRequest(req);
    yield* say(runId, ok ? `${req._id} is back in the queue. The earlier decision is kept in its history.` : `${req._id} changed while we were talking. Open it again to see where it stands.`);
    if (ok) yield* options({ label: `Review ${req._id} now`, prompt: `Review ${req._id}` });
  }

  /** The model writes the letter; without one, a template does. */
  async function* letter(req: AuthRequest): AsyncGenerator<AgentEvent> {
    const d = req.determination;
    if (!d) return yield* aboutClosed(req);
    const template = `Dear ${req.requestedBy.split(",")[0]}, regarding prior-authorization request ${req._id} for ${req.service.display} for your patient ${patientName(req.patient)}: the decision is "${OUTCOME_LABEL[d.outcome]}". ${d.rationale} Please reply with any additional records you would like us to consider.`;
    const writer = deps.writer ?? scripted(template, delay ? 20 : 0);
    const messageId = `${runId}_letter`;
    yield { type: "TEXT_MESSAGE_START", messageId, role: "assistant" };
    try {
      for await (const delta of writer.write(
        "Write a short, plain letter (under 150 words) from a health plan's utilization-review team to the requesting provider about a prior-authorization decision. Use only the facts given. No placeholders, no markdown.",
        JSON.stringify({ request: req._id, service: req.service.display, patient: patientName(req.patient), provider: req.requestedBy, decision: OUTCOME_LABEL[d.outcome], rationale: d.rationale }),
      ))
        yield { type: "TEXT_MESSAGE_CONTENT", messageId, delta };
    } catch {
      yield { type: "TEXT_MESSAGE_CONTENT", messageId, delta: template };
    }
    yield { type: "TEXT_MESSAGE_END", messageId };
  }
}
