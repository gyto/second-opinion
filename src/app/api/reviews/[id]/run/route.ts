import { runReview } from "@/lib/agent";
import { getRequest, saveDraft } from "@/lib/db";
import { encodeEvent, type AgentEvent } from "@/lib/events";
import { configuredWriter } from "@/lib/llm";
import { getUser } from "@/lib/session";

/**
 * BFF endpoint: runs the review agent for one request and streams AG-UI events as Server-Sent Events.
 * POST (not GET) because a run has a side effect: it saves the draft.
 */
export async function POST(_req: Request, ctx: RouteContext<"/api/reviews/[id]/run">) {
  if (!(await getUser())) return Response.json({ error: "Not signed in" }, { status: 401 });
  const { id } = await ctx.params;
  const request = await getRequest(id);
  if (!request) return Response.json({ error: "Request not found" }, { status: 404 });
  if (request.status !== "pending") return Response.json({ error: "Request is already closed" }, { status: 409 });

  const events = runReview(request, { writer: configuredWriter() });
  const encoder = new TextEncoder();

  // pull() runs only when the client is ready for more, so a slow reader slows the agent (backpressure).
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      let event: AgentEvent;
      try {
        const next = await events.next();
        if (next.done) return controller.close();
        event = next.value;
        if (event.type === "CUSTOM" && event.name === "approval_required") {
          await saveDraft(id, { ...event.value.draft, model: event.value.model });
        }
      } catch (err) {
        console.error("Agent run failed", err);
        event = { type: "RUN_ERROR", message: "The review agent failed. Try again." };
        controller.enqueue(encoder.encode(encodeEvent(event)));
        return controller.close();
      }
      controller.enqueue(encoder.encode(encodeEvent(event)));
    },
    // Reviewer navigated away: stop the agent (and any model call) instead of finishing in the background.
    async cancel() {
      await events.return(undefined);
    },
  });

  return new Response(body, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
    },
  });
}
