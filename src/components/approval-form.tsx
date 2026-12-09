"use client";

import { useState, useTransition } from "react";
import { RotateCcw } from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { rejectDraft, signDecision } from "@/app/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import type { Draft, Outcome } from "@/lib/domain";
import { OUTCOME_LABEL } from "@/lib/labels";
import { signSchema, type SignInput } from "@/lib/sign-schema";

/** Human-in-the-loop step: the reviewer signs the draft as is, edits it first, or rejects it. */
export type Closed = { status: "signed"; outcome: Outcome; edited: boolean } | { status: "rejected" };

/** The call itself failed, usually because a new version was deployed after this page loaded (its Server Action IDs changed). */
const actionFailed = () => ({ ok: false as const, error: "The app was updated while this page was open. Reload the page and sign again; this conversation is kept." });

export function ApprovalForm({ requestId, runId, draft, model, onClosed, onRegenerate }: { requestId: string; runId: string; draft: Draft; model: string; onClosed: (c: Closed) => void; onRegenerate?: () => void }) {
  const [serverError, setServerError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const form = useForm<SignInput>({
    resolver: zodResolver(signSchema),
    defaultValues: { outcome: draft.outcome, rationale: draft.rationale },
  });
  const { errors, isDirty } = form.formState;

  const submit = form.handleSubmit((values) =>
    startTransition(async () => {
      const result = await signDecision(requestId, runId, values).catch(actionFailed);
      if (result.ok) onClosed({ status: "signed", outcome: values.outcome, edited: isDirty });
      else setServerError(result.error);
    }),
  );
  const reject = () =>
    startTransition(async () => {
      const result = await rejectDraft(requestId).catch(actionFailed);
      if (result.ok) onClosed({ status: "rejected" });
      else setServerError(result.error);
    });

  return (
    <form onSubmit={submit} className="space-y-5 rounded-xl border bg-card p-5 shadow-[0_8px_24px_rgba(0,0,0,0.06)]" aria-labelledby={`sign-${requestId}`} noValidate>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 id={`sign-${requestId}`} className="font-medium">Sign off {requestId}</h3>
        {isDirty && <Badge variant="secondary">Edited by you</Badge>}
        <span className="text-muted-foreground ml-auto font-mono text-xs">Drafted by {model}</span>
      </div>

      <fieldset className="space-y-2">
        <legend className="mb-3 text-sm font-medium">Decision</legend>
        <Controller
          control={form.control}
          name="outcome"
          render={({ field }) => (
            <RadioGroup value={field.value} onValueChange={(v) => field.onChange(v as Outcome)} aria-invalid={!!errors.outcome}>
              {(Object.keys(OUTCOME_LABEL) as Outcome[]).map((o) => (
                <div key={o} className="flex items-center gap-2">
                  <RadioGroupItem value={o} id={`${requestId}-outcome-${o}`} />
                  <Label htmlFor={`${requestId}-outcome-${o}`} className="font-normal">
                    {OUTCOME_LABEL[o]}
                    {o === draft.outcome && <span className="text-muted-foreground text-xs">AI suggestion</span>}
                  </Label>
                </div>
              ))}
            </RadioGroup>
          )}
        />
      </fieldset>

      <div className="space-y-2">
        <Label htmlFor={`${requestId}-rationale`}>Rationale</Label>
        <Textarea id={`${requestId}-rationale`} rows={5} aria-invalid={!!errors.rationale} aria-describedby={errors.rationale ? `${requestId}-rationale-error` : undefined} {...form.register("rationale")} />
        {errors.rationale && <p id={`${requestId}-rationale-error`} className="text-sm text-destructive">{errors.rationale.message}</p>}
      </div>

      {serverError && (
        <Alert variant="destructive">
          <AlertDescription>{serverError}</AlertDescription>
        </Alert>
      )}

      {/* The signature line: the one place the ink accent fills a button. */}
      <div className="flex flex-wrap items-center gap-2 border-t pt-4">
        <Button type="submit" disabled={pending}>{isDirty ? "Sign edited decision" : "Sign and submit"}</Button>
        <Button type="button" variant="ghost" disabled={pending} onClick={reject}>Reject draft</Button>
        {onRegenerate && (
          <Button type="button" variant="ghost" disabled={pending} onClick={onRegenerate}>
            <RotateCcw aria-hidden /> Regenerate
          </Button>
        )}
        <span className="text-muted-foreground ml-auto text-xs">Nothing is sent until you sign</span>
      </div>
    </form>
  );
}
