import { z } from "zod";
import { respond } from "@/lib/assistant";
import { getRequest, listRequests, reopenRequest, saveDraft } from "@/lib/db";
import { encodeEvent, type AgentEvent } from "@/lib/events";
import { configuredWriter } from "@/lib/llm";
import { getUser } from "@/lib/session";

// The body comes from the browser, so its shape and size are checked before use.
const runAgentInput = z.object({
  threadId: z.string().max(100),
  runId: z.string().max(100),
  messages: z.array(z.object({ id: z.string().max(100), role: z.enum(["user", "assistant"]), content: z.string().max(4000) })).min(1).max(200),
});

/**
 * BFF agent endpoint (AG-UI): POST a RunAgentInput, get the run back as Server-Sent Events.
 * POST, not GET, because a run can change data (it saves drafts) and the body can be large.
 */
export async function POST(req: Request) {
  if (!(await getUser())) return Response.json({ error: "Not signed in" }, { status: 401 });
  const parsed = runAgentInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid request body" }, { status: 400 });

  const events = respond(parsed.data, { getRequest, listRequests, reopenRequest, writer: configuredWriter() });
  const encoder = new TextEncoder();
  const send = (controller: ReadableStreamDefaultController<Uint8Array>, e: AgentEvent) => controller.enqueue(encoder.encode(encodeEvent(e)));

  // pull() runs only when the client is ready for more, so a slow reader slows the agent (backpressure).
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await events.next();
        if (next.done) return controller.close();
        const e = next.value;
        // The draft is stored on the server, so signing never trusts a draft sent back by the browser.
        if (e.type === "CUSTOM" && e.name === "approval_required") await saveDraft(e.value.requestId, { ...e.value.draft, model: e.value.model, runId: e.value.runId });
        send(controller, e);
      } catch (err) {
        console.error("Agent run failed", err);
        send(controller, { type: "RUN_ERROR", message: "The agent failed. Try again." });
        controller.close();
      }
    },
    // The user left or pressed Stop: end the agent (and any model call) instead of finishing in the background.
    async cancel() {
      await events.return(undefined);
    },
  });

  return new Response(body, {
    headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", "x-accel-buffering": "no" },
  });
}
