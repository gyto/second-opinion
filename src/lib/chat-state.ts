import type { Draft, Outcome } from "./domain";
import type { AgentEvent, RunAgentInput, ToolName } from "./events";

export type ChatItem =
  | { kind: "user"; id: string; text: string }
  | { kind: "assistant"; id: string; text: string; error?: boolean }
  | { kind: "tool"; id: string; name: ToolName; args: string; result?: string }
  | { kind: "suggestions"; id: string; options: { label: string; prompt: string; hint?: string }[] }
  | { kind: "approval"; id: string; requestId: string; runId: string; draft: Draft; model: string; status: "open" | "signed" | "rejected" | "replaced"; outcome?: Outcome };

export type ChatState = { items: ChatItem[]; running: boolean };

export type ChatAction =
  | { type: "send"; id: string; text: string }
  | { type: "event"; event: AgentEvent }
  | { type: "fail"; message: string }
  | { type: "closed"; approvalId: string; status: "signed" | "rejected"; outcome?: Outcome; note: string }
  | { type: "restore"; items: ChatItem[] };

export const initialChat: ChatState = { items: [], running: false };

const patch = (items: ChatItem[], id: string, f: (i: ChatItem) => ChatItem) => items.map((i) => (i.id === id ? f(i) : i));

/** Folds user actions and the agent's AG-UI events into the conversation. Pure, so it is tested without a browser. */
export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case "send":
      return { items: [...state.items, { kind: "user", id: action.id, text: action.text }], running: true };
    case "fail":
      return { items: [...state.items, { kind: "assistant", id: `err_${state.items.length}`, text: action.message, error: true }], running: false };
    case "closed":
      return {
        running: false,
        items: [
          ...patch(state.items, action.approvalId, (i) => (i.kind === "approval" ? { ...i, status: action.status, outcome: action.outcome } : i)),
          { kind: "assistant", id: `${action.approvalId}_done`, text: action.note },
        ],
      };
    case "event":
      return applyEvent(state, action.event);
    case "restore":
      // A run cut off by leaving the page can't resume, so its unfinished tool calls are dropped.
      return { items: action.items.filter((i) => i.kind !== "tool" || i.result !== undefined), running: false };
  }
}

function applyEvent(state: ChatState, e: AgentEvent): ChatState {
  const items = state.items;
  switch (e.type) {
    case "TEXT_MESSAGE_START":
      return { ...state, items: [...items, { kind: "assistant", id: e.messageId, text: "" }] };
    case "TEXT_MESSAGE_CONTENT":
      return { ...state, items: patch(items, e.messageId, (i) => (i.kind === "assistant" ? { ...i, text: i.text + e.delta } : i)) };
    case "TOOL_CALL_START":
      return { ...state, items: [...items, { kind: "tool", id: e.toolCallId, name: e.toolCallName, args: "" }] };
    case "TOOL_CALL_ARGS":
      return { ...state, items: patch(items, e.toolCallId, (i) => (i.kind === "tool" ? { ...i, args: i.args + e.delta } : i)) };
    case "TOOL_CALL_RESULT":
      return { ...state, items: patch(items, e.toolCallId, (i) => (i.kind === "tool" ? { ...i, result: e.content } : i)) };
    case "CUSTOM":
      if (e.name === "suggestions") return { ...state, items: [...items, { kind: "suggestions", id: `suggest_${items.length}`, options: e.value.options }] };
      // A new draft for the same request replaces the open card: only the latest draft can be signed.
      return {
        ...state,
        items: [
          ...items.map((i) => (i.kind === "approval" && i.status === "open" && i.requestId === e.value.requestId ? { ...i, status: "replaced" as const } : i)),
          { kind: "approval", id: `approval_${e.value.requestId}_${items.length}`, ...e.value, status: "open" },
        ],
      };
    case "RUN_ERROR":
      return { items: [...items, { kind: "assistant", id: `err_${items.length}`, text: e.message, error: true }], running: false };
    case "RUN_FINISHED":
      return { ...state, running: false };
    default:
      return state;
  }
}

/** The open sign-off card, if the agent is waiting for one. */
export const openApproval = (s: ChatState) => s.items.findLast((i): i is Extract<ChatItem, { kind: "approval" }> => i.kind === "approval" && i.status === "open");

/** The conversation as AG-UI messages, to send with the next run. */
export const toMessages = (s: ChatState): RunAgentInput["messages"] =>
  s.items.flatMap((i) => (i.kind === "user" || (i.kind === "assistant" && !i.error) ? [{ id: i.id, role: i.kind, content: i.text }] : []));
