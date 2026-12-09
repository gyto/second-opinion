"use client";

import { useState, useTransition } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { rejectDraft, signDecision } from "@/app/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import type { Draft, Outcome } from "@/lib/domain";
import { OUTCOME_LABEL } from "@/lib/labels";
import { signSchema, type SignInput } from "@/lib/sign-schema";

/** Human-in-the-loop step: the reviewer signs the draft as is, edits it first, or rejects it. */
export type Closed = { status: "signed"; outcome: Outcome; edited: boolean } | { status: "rejected" };

export function ApprovalForm({ requestId, draft, model, onClosed }: { requestId: string; draft: Draft; model: string; onClosed: (c: Closed) => void }) {
  const [serverError, setServerError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const form = useForm<SignInput>({
    resolver: zodResolver(signSchema),
    defaultValues: { outcome: draft.outcome, rationale: draft.rationale },
  });
  const { errors, isDirty } = form.formState;

  const submit = form.handleSubmit((values) =>
    startTransition(async () => {
      const result = await signDecision(requestId, values);
      if (result.ok) onClosed({ status: "signed", outcome: values.outcome, edited: isDirty });
      else setServerError(result.error);
    }),
  );
  const reject = () =>
    startTransition(async () => {
      const result = await rejectDraft(requestId);
      if (result.ok) onClosed({ status: "rejected" });
      else setServerError(result.error);
    });

  return (
    <form onSubmit={submit} className="space-y-4 rounded-lg border-2 border-primary/30 bg-card p-4" aria-labelledby={`sign-${requestId}`} noValidate>
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={`sign-${requestId}`} className="font-semibold">Your signature is needed for {requestId}</h3>
        <Badge variant="outline">Drafted by {model}</Badge>
        {isDirty && <Badge variant="warning">Edited by you</Badge>}
      </div>

      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">Decision</legend>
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
                    {o === draft.outcome && <span className="text-muted-foreground ml-1 text-xs">(AI suggestion)</span>}
                  </Label>
                </div>
              ))}
            </RadioGroup>
          )}
        />
      </fieldset>

      <div className="space-y-2">
        <Label htmlFor={`${requestId}-rationale`}>Rationale (sent with the decision)</Label>
        <Textarea id={`${requestId}-rationale`} rows={5} aria-invalid={!!errors.rationale} aria-describedby={errors.rationale ? `${requestId}-rationale-error` : undefined} {...form.register("rationale")} />
        {errors.rationale && <p id={`${requestId}-rationale-error`} className="text-sm text-destructive">{errors.rationale.message}</p>}
      </div>

      {serverError && <p role="alert" className="text-sm text-destructive">{serverError}</p>}

      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>{isDirty ? "Sign edited decision" : "Sign and submit"}</Button>
        <Button type="button" variant="outline" disabled={pending} onClick={reject}>Reject draft, review manually</Button>
      </div>
    </form>
  );
}
