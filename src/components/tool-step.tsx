import { Check, CheckCircle2, CircleHelp, CircleX, Loader2 } from "lucide-react";
import type { CriterionResult, Outcome, RequestStatus } from "@/lib/domain";
import { OUTCOME_LABEL, STATUS_LABEL, TOOL_LABEL } from "@/lib/labels";
import type { ChatItem } from "@/lib/chat-state";

type ToolStep = Extract<ChatItem, { kind: "tool" }>;

/** A tool call in the conversation: what the agent did, its arguments, and a view of the result. */
export function StepItem({ step, onPrompt }: { step: ToolStep; onPrompt: (text: string) => void }) {
  const done = step.result !== undefined;
  return (
    <div className="rounded-xl border bg-card px-4 py-3">
      <div className="flex items-center gap-2 text-sm font-medium">
        {done ? <Check className="size-4 text-muted-foreground" strokeWidth={1.5} aria-hidden /> : <Loader2 className="size-4 animate-spin text-muted-foreground" strokeWidth={1.5} aria-hidden />}
        {TOOL_LABEL[step.name]}
        <code className="text-muted-foreground ml-auto truncate font-mono text-xs font-normal" title={step.args}>{step.name}</code>
      </div>
      {done && <StepResult step={step} onPrompt={onPrompt} />}
    </div>
  );
}

const RESULT_ICON = {
  met: <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" strokeWidth={1.5} aria-label="Met" />,
  not_met: <CircleX className="mt-0.5 size-4 shrink-0 text-destructive" strokeWidth={1.5} aria-label="Not met" />,
  missing: <CircleHelp className="mt-0.5 size-4 shrink-0 text-caution" strokeWidth={1.5} aria-label="Missing" />,
};

/** Generative UI: each tool's JSON result gets its own small view. */
function StepResult({ step, onPrompt }: { step: ToolStep; onPrompt: (text: string) => void }) {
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
    case "list_queue":
    case "search_requests":
      return (
        <ul className="mt-2 divide-y rounded-md border text-sm">
          {(data as { id: string; patient: string; service: string; priority: string; status?: RequestStatus }[]).map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-3 py-2">
              <button type="button" onClick={() => onPrompt(r.status && r.status !== "pending" ? `Tell me about ${r.id}` : `Review ${r.id}`)} className="font-mono text-xs text-primary hover:underline focus-visible:underline" aria-label={`${r.status && r.status !== "pending" ? "Open" : "Review"} ${r.id}, ${r.patient}`}>
                {r.id}
              </button>
              <span className="font-medium">{r.patient}</span>
              <span className="text-muted-foreground truncate">{r.service}</span>
              {r.status && r.status !== "pending" ? (
                <span className="text-muted-foreground ml-auto text-xs">{STATUS_LABEL[r.status]}</span>
              ) : (
                r.priority === "urgent" && <span className="ml-auto text-xs font-medium text-destructive">Urgent</span>
              )}
            </li>
          ))}
        </ul>
      );
    case "get_request":
      return <p className="text-muted-foreground mt-1 text-sm">{data.service} for {data.diagnosis}</p>;
    default:
      return <p className="text-muted-foreground mt-1 text-sm">Suggested: {OUTCOME_LABEL[data.outcome as Outcome]}</p>;
  }
}
