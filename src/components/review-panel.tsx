"use client";

import { useEffect, useReducer, useRef } from "react";
import { CheckCircle2, CircleAlert, CircleHelp, CircleX, Loader2 } from "lucide-react";
import { ApprovalForm } from "@/components/approval-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { CriterionResult, Outcome } from "@/lib/domain";
import { readEvents } from "@/lib/events";
import { OUTCOME_LABEL, TOOL_LABEL } from "@/lib/labels";
import { reviewReducer, type ToolStep } from "@/lib/review-state";

/** Client Component: starts an agent run and renders its event stream live. */
export function ReviewPanel({ requestId }: { requestId: string }) {
  const [state, dispatch] = useReducer(reviewReducer, { phase: "idle" });
  const abortRef = useRef<AbortController | null>(null);

  // Leaving the page cancels the stream; the server then stops the agent too.
  useEffect(() => () => abortRef.current?.abort(), []);

  async function start() {
    abortRef.current?.abort();
    const abort = (abortRef.current = new AbortController());
    dispatch({ type: "start" });
    try {
      // fetch + a stream reader, not EventSource: EventSource can only send GET requests.
      const res = await fetch(`/api/reviews/${requestId}/run`, { method: "POST", signal: abort.signal });
      if (!res.ok || !res.body) {
        const { error } = (await res.json().catch(() => ({}))) as { error?: string };
        return dispatch({ type: "fail", message: error ?? `Request failed (${res.status})` });
      }
      for await (const event of readEvents(res.body)) dispatch({ type: "event", event });
    } catch (err) {
      if (!abort.signal.aborted) dispatch({ type: "fail", message: err instanceof Error ? err.message : "Connection lost" });
    }
  }

  const running = state.phase === "running";
  return (
    <Card className="h-fit">
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="grid gap-1">
          <CardTitle>AI review</CardTitle>
          <CardDescription>The agent drafts a decision. Nothing is sent until you sign it.</CardDescription>
        </div>
        {(state.phase === "idle" || state.phase === "error") && (
          <Button onClick={start}>{state.phase === "idle" ? "Start review" : "Try again"}</Button>
        )}
      </CardHeader>

      {state.phase !== "idle" && (
        <CardContent className="space-y-5">
          {/* Screen readers hear the progress without the whole panel being re-read. */}
          <p className="sr-only" role="status" aria-live="polite">
            {running ? `Reviewing: ${state.steps.at(-1) ? TOOL_LABEL[state.steps.at(-1)!.name] : "starting"}` : state.phase === "awaiting_signature" ? "Draft ready. Waiting for your signature." : ""}
          </p>

          <ol className="space-y-3" aria-label="Agent steps">
            {state.steps.map((step) => (
              <StepItem key={step.id} step={step} />
            ))}
          </ol>

          {(state.text || running) && state.steps.some((s) => s.name === "draft_determination" && s.result) && (
            <section aria-label="Draft rationale" className="rounded-lg border bg-muted/40 p-4 text-sm leading-relaxed">
              {state.text}
              {running && <span aria-hidden className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-foreground/60 align-text-bottom" />}
            </section>
          )}

          {state.phase === "error" && (
            <p role="alert" className="flex items-center gap-2 text-sm text-destructive">
              <CircleAlert className="size-4" /> {state.message}
            </p>
          )}

          {state.phase === "awaiting_signature" && <ApprovalForm requestId={requestId} draft={state.draft} model={state.model} />}
        </CardContent>
      )}
    </Card>
  );
}

function StepItem({ step }: { step: ToolStep }) {
  const done = step.result !== undefined;
  return (
    <li className="rounded-lg border p-3">
      <div className="flex items-center gap-2 text-sm font-medium">
        {done ? <CheckCircle2 className="size-4 text-success" aria-hidden /> : <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden />}
        {TOOL_LABEL[step.name]}
        <code className="text-muted-foreground ml-auto truncate text-xs" title={step.args}>{step.name}({step.args})</code>
      </div>
      {done && <StepResult step={step} />}
    </li>
  );
}

const RESULT_ICON = {
  met: <CheckCircle2 className="size-4 shrink-0 text-success" aria-label="Met" />,
  not_met: <CircleX className="size-4 shrink-0 text-destructive" aria-label="Not met" />,
  missing: <CircleHelp className="size-4 shrink-0 text-warning" aria-label="Missing" />,
};

/** Generative UI: each tool's JSON result gets its own small view. */
function StepResult({ step }: { step: ToolStep }) {
  const data = JSON.parse(step.result!);
  switch (step.name) {
    case "check_criteria":
      return (
        <ul className="mt-2 space-y-1.5 text-sm">
          {(data as CriterionResult[]).map((c) => (
            <li key={c.id} className="flex items-start gap-2">
              {RESULT_ICON[c.result]}
              <span>
                {c.text}
                <span className="text-muted-foreground block text-xs">{c.evidence}</span>
              </span>
            </li>
          ))}
        </ul>
      );
    case "get_coverage_policy":
      return <p className="text-muted-foreground mt-1 text-sm">{data.title} ({data.id}), {data.criteria.length} criteria</p>;
    case "get_request":
      return <p className="text-muted-foreground mt-1 text-sm">{data.service} for {data.diagnosis}</p>;
    default:
      return <p className="text-muted-foreground mt-1 text-sm">Suggested: {OUTCOME_LABEL[data.outcome as Outcome]}</p>;
  }
}
