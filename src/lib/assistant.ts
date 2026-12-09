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

/** What the assistant understands, shown for "help" and whenever a message doesn't match. */
export const COMMANDS = [
  { label: "Show the queue", prompt: "Show the queue", hint: "Lists the requests waiting for a decision, urgent ones first." },
  { label: "Find Victor", prompt: "Find Victor", hint: "Searches by patient name, service or health plan. Small typos are fine." },
  { label: "Review the next urgent request", prompt: "Review the next urgent request", hint: "Picks the oldest urgent request and drafts a decision for you." },
  { label: "Review PA-1003", prompt: "Review PA-1003", hint: "Reviews one request by its number. Every request number starts with PA-." },
];
const HELP_TEXT =
  'Here is what I understand. Tap one to try it, or type your own version. When a sign-off card is open, type "sign" or "reject". After a decision is signed, I can explain it, draft a letter to the provider, or reopen it.';

const SEARCH = /^\s*(find|search( for)?|look ?up|look for|who is)\b/i;

/** Every word of the query must match a word of the name, service or plan: a prefix, or one typo away for longer words. */
export function matchRequests(rows: QueueRow[], query: string): QueueRow[] {
  const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const terms = norm(query).split(/[^a-z0-9]+/).filter(Boolean);
  const close = (a: string, b: string) => b.startsWith(a) || (a.length >= 4 && Math.abs(a.length - b.length) <= 1 && editDistance(a, b) <= 1);
  return rows.filter((r) => {
    const words = norm(`${patientName(r.patient)} ${r.service.display} ${r.coverage.payor}`).split(/[^a-z0-9]+/);
    return terms.every((t) => words.some((w) => close(t, w)));
  });
}

function editDistance(a: string, b: string) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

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
  } else if (SEARCH.test(text)) {
    yield* search(text.replace(SEARCH, "").replace(/^(for|patient|patients|named|requests?)\s+/gi, "").trim());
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
    yield* say(runId, /^\s*(help|commands?|\?|what can (you|i))/i.test(text) ? HELP_TEXT : `I didn't understand that. ${HELP_TEXT}`);
    yield* options(...COMMANDS);
  }

  yield { type: "RUN_FINISHED", threadId, runId };

  /** Finds requests by patient name, service or plan. Close spellings count, so "viktor" finds Victor. */
  async function* search(query: string): AsyncGenerator<AgentEvent> {
    if (!query) return yield* say(runId, 'Who should I look for? Try "find Victor" or "find knee MRI".');
    let hits: QueueRow[] = [];
    yield* toolCaller(runId, delay)("search_requests", { query, limit: 8 }, async () => {
      hits = matchRequests(await deps.listRequests(), query);
      return hits.slice(0, 8).map((r) => ({ id: r._id, patient: patientName(r.patient), service: r.service.display, priority: r.priority, status: r.status }));
    });
    yield* say(
      runId,
      hits.length
        ? `${hits.length} request${hits.length === 1 ? "" : "s"} match "${query}"${hits.length > 8 ? ". Here are the first 8" : ""}. Pick one.`
        : `Nothing matches "${query}". Try part of a name, a service like "knee MRI", or a plan.`,
    );
  }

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
