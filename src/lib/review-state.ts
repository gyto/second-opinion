import type { Draft } from "./domain";
import type { AgentEvent, ToolName } from "./events";

export type ToolStep = { id: string; name: ToolName; args?: string; result?: string };

export type ReviewState =
  | { phase: "idle" }
  | { phase: "running"; steps: ToolStep[]; text: string }
  | { phase: "awaiting_signature"; steps: ToolStep[]; text: string; draft: Draft; model: string }
  | { phase: "error"; steps: ToolStep[]; text: string; message: string };

export type ReviewAction = { type: "start" } | { type: "event"; event: AgentEvent } | { type: "fail"; message: string };

const updateStep = (steps: ToolStep[], id: string, patch: Partial<ToolStep>) => steps.map((s) => (s.id === id ? { ...s, ...patch } : s));

/** Folds the agent's event stream into what the screen shows. Pure, so it is tested without a browser. */
export function reviewReducer(state: ReviewState, action: ReviewAction): ReviewState {
  if (action.type === "start") return { phase: "running", steps: [], text: "" };
  const base = state.phase === "idle" ? { steps: [], text: "" } : { steps: state.steps, text: state.text };
  if (action.type === "fail") return { phase: "error", ...base, message: action.message };
  if (state.phase !== "running") return state;

  const e = action.event;
  switch (e.type) {
    case "TOOL_CALL_START":
      return { ...state, steps: [...state.steps, { id: e.toolCallId, name: e.toolCallName }] };
    case "TOOL_CALL_ARGS":
      return { ...state, steps: updateStep(state.steps, e.toolCallId, { args: (state.steps.find((s) => s.id === e.toolCallId)?.args ?? "") + e.delta }) };
    case "TOOL_CALL_RESULT":
      return { ...state, steps: updateStep(state.steps, e.toolCallId, { result: e.content }) };
    case "TEXT_MESSAGE_CONTENT":
      return { ...state, text: state.text + e.delta };
    case "CUSTOM":
      return { phase: "awaiting_signature", steps: state.steps, text: state.text, draft: e.value.draft, model: e.value.model };
    case "RUN_ERROR":
      return { phase: "error", steps: state.steps, text: state.text, message: e.message };
    default:
      return state;
  }
}
