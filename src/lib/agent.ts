import type { AuthRequest, CriterionResult, Draft, Outcome } from "./domain";
import { patientName } from "./domain";
import type { AgentEvent, ToolName } from "./events";
import { evaluate, findPolicy, recommend, type Policy } from "./policies";
import { scripted, type Writer } from "./llm";

const SYSTEM_PROMPT = `You help a utilization-review nurse check a prior-authorization request.
Write a short rationale (3 to 4 sentences, plain text, no lists or markdown) for the recommended outcome.
Use only the facts and criteria given. Do not change the outcome. For a denial, say a physician reviewer must confirm it.`;

const OUTCOME_WORDS: Record<Outcome, string> = { approve: "approve", pend: "pend for more information", deny: "deny" };

/** Fallback rationale written from the criteria alone. Also used when no model is configured. */
export function templateRationale(req: AuthRequest, policy: Policy, criteria: CriterionResult[], outcome: Outcome) {
  const list = (r: CriterionResult["result"]) => criteria.filter((c) => c.result === r).map((c) => c.evidence);
  switch (outcome) {
    case "approve":
      return `${criteria.length === 1 ? "The one criterion" : `All ${criteria.length} criteria`} of the "${policy.title}" policy ${criteria.length === 1 ? "is" : "are"} documented and met (${list("met").join("; ")}). The request for ${req.service.display} is consistent with the policy. Recommend approval.`;
    case "pend":
      return `The request cannot be decided yet: ${list("missing").join("; ")}. Recommend pending the request and asking ${req.requestedBy} for the missing records before a decision.`;
    case "deny":
      return `The records do not meet the "${policy.title}" policy: ${list("not_met").join("; ")}. Recommend denial of ${req.service.display}. A physician reviewer must confirm any denial before it is sent.`;
  }
}

type Options = { writer: Writer | null; stepDelayMs?: number; runId: string };

/**
 * The review agent. A fixed plan of four tool calls: the criteria check is plain code,
 * so the outcome is repeatable; the model only writes the explanation.
 * Yields AG-UI events (inside a run started by the caller) and always ends by asking a person to sign.
 */
export async function* runReview(req: AuthRequest, { writer, stepDelayMs = 400, runId }: Options): AsyncGenerator<AgentEvent> {
  const tool = toolCaller(runId, stepDelayMs);

  yield* tool("get_request", { id: req._id }, () => ({
    patient: patientName(req.patient),
    service: `${req.service.code} ${req.service.display}`,
    diagnosis: `${req.diagnosis.code} ${req.diagnosis.display}`,
    facts: req.facts,
  }));

  const policy = findPolicy(req.service.code);
  if (!policy) {
    yield* say(runId, `There is no coverage policy for ${req.service.display} (${req.service.code}), so I can't draft a decision. Please review this one manually.`);
    return;
  }
  yield* tool("get_coverage_policy", { serviceCode: req.service.code }, () => ({ id: policy.id, title: policy.title, criteria: policy.criteria.map((c) => c.text) }));

  const criteria = evaluate(policy, req);
  yield* tool("check_criteria", { policyId: policy.id }, () => criteria);

  const outcome = recommend(criteria);
  yield* tool("draft_determination", { outcome }, () => ({ outcome }));

  const fallback = templateRationale(req, policy, criteria, outcome);
  const prompt = JSON.stringify({ recommendedOutcome: OUTCOME_WORDS[outcome], policy: policy.title, service: req.service.display, diagnosis: req.diagnosis.display, requestedBy: req.requestedBy, criteria });

  const messageId = `${runId}_rationale`;
  yield { type: "TEXT_MESSAGE_START", messageId, role: "assistant" };
  let rationale = "";
  let model = (writer ?? scripted(fallback)).model;
  try {
    for await (const delta of (writer ?? scripted(fallback)).write(SYSTEM_PROMPT, prompt)) {
      rationale += delta;
      yield { type: "TEXT_MESSAGE_CONTENT", messageId, delta };
    }
  } catch (err) {
    // A model that is down should not block the review: finish with the template text.
    if (rationale) throw err;
    console.warn("Model failed, using scripted rationale:", err);
    model = "Scripted (model unavailable)";
    for await (const delta of scripted(fallback, stepDelayMs ? 30 : 0).write("", "")) {
      rationale += delta;
      yield { type: "TEXT_MESSAGE_CONTENT", messageId, delta };
    }
  }
  yield { type: "TEXT_MESSAGE_END", messageId };

  const draft: Draft = { outcome, criteria, rationale: rationale.trim() };
  yield { type: "CUSTOM", name: "approval_required", value: { requestId: req._id, runId, draft, model } };
}

/** Emits one tool call as AG-UI events: start, arguments, end, then the result. Ids are unique per run. */
export function toolCaller(runId: string, stepDelayMs: number) {
  let n = 0;
  return async function* tool(name: ToolName, args: object, result: () => unknown | Promise<unknown>): AsyncGenerator<AgentEvent> {
    const toolCallId = `${runId}_call_${++n}`;
    yield { type: "TOOL_CALL_START", toolCallId, toolCallName: name };
    yield { type: "TOOL_CALL_ARGS", toolCallId, delta: JSON.stringify(args) };
    yield { type: "TOOL_CALL_END", toolCallId };
    if (stepDelayMs) await new Promise((r) => setTimeout(r, stepDelayMs));
    yield { type: "TOOL_CALL_RESULT", toolCallId, messageId: `${toolCallId}_result`, content: JSON.stringify(await result()) };
  };
}

let said = 0;
/** A short assistant message, sent as one AG-UI text message. */
export async function* say(runId: string, text: string): AsyncGenerator<AgentEvent> {
  const messageId = `${runId}_msg_${++said}`;
  yield { type: "TEXT_MESSAGE_START", messageId, role: "assistant" };
  yield { type: "TEXT_MESSAGE_CONTENT", messageId, delta: text };
  yield { type: "TEXT_MESSAGE_END", messageId };
}
