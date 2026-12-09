import type { Draft } from "./domain";

/**
 * Events the agent streams to the browser. Names and fields follow the AG-UI protocol
 * (https://docs.ag-ui.com), so an AG-UI client could read this stream as well.
 * It is a discriminated union: `type` tells TypeScript which fields exist.
 */
export type AgentEvent =
  | { type: "RUN_STARTED"; threadId: string; runId: string }
  | { type: "TOOL_CALL_START"; toolCallId: string; toolCallName: ToolName }
  | { type: "TOOL_CALL_ARGS"; toolCallId: string; delta: string }
  | { type: "TOOL_CALL_END"; toolCallId: string }
  | { type: "TOOL_CALL_RESULT"; toolCallId: string; messageId: string; content: string }
  | { type: "TEXT_MESSAGE_START"; messageId: string; role: "assistant" }
  | { type: "TEXT_MESSAGE_CONTENT"; messageId: string; delta: string }
  | { type: "TEXT_MESSAGE_END"; messageId: string }
  // Human-in-the-loop: the run stops here and waits for a person to sign.
  | { type: "CUSTOM"; name: "approval_required"; value: { requestId: string; runId: string; draft: Draft; model: string } }
  // Quick replies the user can click; each sends its prompt as the next message.
  | { type: "CUSTOM"; name: "suggestions"; value: { options: { label: string; prompt: string; hint?: string }[] } }
  | { type: "RUN_FINISHED"; threadId: string; runId: string }
  | { type: "RUN_ERROR"; message: string };

export type ToolName = "list_queue" | "search_requests" | "get_request" | "get_coverage_policy" | "check_criteria" | "draft_determination";

/** What the browser sends to start a run (AG-UI RunAgentInput, trimmed). */
export type RunAgentInput = {
  threadId: string;
  runId: string;
  messages: { id: string; role: "user" | "assistant"; content: string }[];
};

/** One SSE frame: `data: <json>` followed by a blank line. */
export const encodeEvent = (e: AgentEvent) => `data: ${JSON.stringify(e)}\n\n`;

/**
 * Reads SSE frames from a fetch() body. Network chunks can split a frame anywhere,
 * so text is buffered until a blank line closes the frame.
 */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<AgentEvent> {
  let buffer = "";
  for await (const text of decodeChunks(body)) {
    buffer += text;
    let end: number;
    while ((end = buffer.indexOf("\n\n")) !== -1) {
      const frame = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const data = frame
        .split("\n")
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trimStart())
        .join("\n");
      if (data) yield JSON.parse(data) as AgentEvent;
    }
  }
}

/** Turns a byte stream into text chunks. A multi-byte character split across chunks is kept intact. */
export async function* decodeChunks(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    yield decoder.decode(value, { stream: true });
  }
}
