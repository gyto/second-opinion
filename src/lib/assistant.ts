import { runReview, say, toolCaller } from "./agent";
import { patientName, type AuthRequest } from "./domain";
import type { AgentEvent, RunAgentInput } from "./events";
import type { QueueRow } from "./db";
import { OUTCOME_LABEL, STATUS_LABEL } from "./labels";
import type { Writer } from "./llm";

export type AssistantDeps = {
  getRequest(id: string): Promise<AuthRequest | null>;
  listRequests(): Promise<QueueRow[]>;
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
    yield* review(await deps.getRequest(`PA-${idMatch[1]}`), `PA-${idMatch[1]}`);
  } else if (/\b(next|urgent|start|begin)\b/i.test(text)) {
    const next = (await deps.listRequests()).find((r) => r.status === "pending");
    if (next) yield* review(await deps.getRequest(next._id), next._id);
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

  async function* review(req: AuthRequest | null, id: string): AsyncGenerator<AgentEvent> {
    if (!req) return yield* say(runId, `I can't find ${id}.`);
    if (req.status !== "pending") {
      const how = req.determination ? `signed by ${req.determination.signedBy}: ${OUTCOME_LABEL[req.determination.outcome]}` : STATUS_LABEL[req.status].toLowerCase();
      return yield* say(runId, `${id} is already closed (${how}).`);
    }
    yield* say(runId, `Reviewing ${id}: ${req.service.display} for ${patientName(req.patient)}.`);
    yield* runReview(req, { writer: deps.writer, stepDelayMs: delay, runId });
  }
}
