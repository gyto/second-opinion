import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getRequestByRecordId } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { patientName, type AuthRequest, type ClinicalFacts } from "@/lib/domain";
import { age, formatDate, OUTCOME_LABEL, OUTCOME_VARIANT, PRIORITY_LABEL, STATUS_LABEL } from "@/lib/labels";

export async function generateMetadata({ params }: PageProps<"/reviews/[id]">): Promise<Metadata> {
  await requireUser();
  return { title: (await getRequestByRecordId((await params).id))?._id ?? "Not found" };
}

const FACT_LABEL: Record<keyof ClinicalFacts, string> = {
  conservativeTherapyWeeks: "Conservative therapy (weeks)",
  priorImaging: "Prior X-ray",
  redFlags: "Red-flag symptoms",
  bmi: "BMI",
  kellgrenLawrenceGrade: "Osteoarthritis grade (K-L)",
  pdl1Percent: "PD-L1 expression (%)",
  ecogStatus: "ECOG performance status",
  symptomatic: "Symptomatic",
  priorEcg: "Prior ECG",
};
const show = (v: unknown) => (typeof v === "boolean" ? (v ? "Yes" : "No") : String(v));

/** Server Component: request details render on the server; only the agent panel is interactive. */
export default async function ReviewPage({ params }: PageProps<"/reviews/[id]">) {
  await requireUser();
  const { id } = await params;
  const req = await getRequestByRecordId(id); // the URL carries the record ID, not the request number
  if (!req) notFound();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/queue" className="text-muted-foreground text-sm hover:underline">← Queue</Link>
        <h1 className="font-mono text-2xl font-medium">{req._id}</h1>
        <span className={req.priority === "urgent" ? "text-destructive text-sm font-medium" : "text-muted-foreground text-sm"}>{PRIORITY_LABEL[req.priority]}</span>
        <span className="text-muted-foreground text-sm">{STATUS_LABEL[req.status]}</span>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <RequestDetails req={req} />
        {req.status === "pending" ? (
          <Card className="h-fit">
            <CardHeader>
              <CardTitle>Not reviewed yet</CardTitle>
              <CardDescription>The assistant checks this request against its coverage policy and drafts a decision for you to sign.</CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild><Link href={`/?review=${req._id}`}>Review with the assistant</Link></Button>
              <History req={req} />
            </CardContent>
          </Card>
        ) : (
          <ClosedSummary req={req} />
        )}
      </div>
    </div>
  );
}

function RequestDetails({ req }: { req: AuthRequest }) {
  const facts = Object.entries(req.facts) as [keyof ClinicalFacts, unknown][];
  return (
    <Card className="h-fit">
      <CardHeader>
        <CardTitle>{patientName(req.patient)}</CardTitle>
        <CardDescription>
          {req.patient.gender === "female" ? "Female" : "Male"}, {age(req.patient.birthDate)} · {req.coverage.payor} {req.coverage.plan} · Member {req.coverage.subscriberId}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <dt className="text-muted-foreground">Service</dt>
          <dd>{req.service.display} <span className="text-muted-foreground font-mono text-xs">{req.service.code}</span></dd>
          <dt className="text-muted-foreground">Diagnosis</dt>
          <dd>{req.diagnosis.display} <span className="text-muted-foreground font-mono text-xs">{req.diagnosis.code}</span></dd>
          <dt className="text-muted-foreground">Requested by</dt>
          <dd>{req.requestedBy}</dd>
          <dt className="text-muted-foreground">Submitted</dt>
          <dd>{formatDate(req.submittedAt)} UTC</dd>
        </dl>
        <h3 className="mt-6 mb-2 text-sm font-medium">Clinical information sent</h3>
        {facts.length ? (
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
            {facts.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{FACT_LABEL[k]}</dt>
                <dd className="text-right font-medium">{show(v)}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-muted-foreground text-sm">None.</p>
        )}
      </CardContent>
    </Card>
  );
}

function History({ req }: { req: AuthRequest }) {
  if (!req.history?.length) return null;
  return (
    <div className="mt-4 border-t pt-4">
      <h3 className="mb-2 text-sm font-medium">Earlier decisions</h3>
      <ul className="space-y-1 text-sm">
        {req.history.map((h, i) => (
          <li key={i} className="text-muted-foreground">
            {"outcome" in h ? `${OUTCOME_LABEL[h.outcome]}, signed by ${h.signedBy}, ${formatDate(h.signedAt)} UTC` : "Sent to manual review"}, then reopened
          </li>
        ))}
      </ul>
    </div>
  );
}

function ClosedSummary({ req }: { req: AuthRequest }) {
  const d = req.determination;
  return (
    <Card className="h-fit">
      <CardHeader>
        <CardTitle>{d ? "Signed decision" : "Sent to manual review"}</CardTitle>
        <CardDescription>{d ? `Signed by ${d.signedBy}, ${formatDate(d.signedAt)} UTC` : "The reviewer rejected the AI draft and took the case over."}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {d && (
          <>
            <div className="flex flex-wrap gap-2">
              <Badge variant={OUTCOME_VARIANT[d.outcome]}>{OUTCOME_LABEL[d.outcome]}</Badge>
              <Badge variant="outline">{d.editedDraft ? "Reviewer edited the AI draft" : "AI draft signed as written"}</Badge>
            </div>
            <p>{d.rationale}</p>
            <p className="text-muted-foreground text-xs">Draft written by {d.model}. AI recommended: {OUTCOME_LABEL[d.draft.outcome]}.</p>
          </>
        )}
        <div className="border-t pt-4">
          <Button asChild variant="outline">
            <Link href={`/?ask=${req._id}`}>Ask in chat</Link>
          </Button>
          <p className="text-muted-foreground mt-2 text-xs">Explain the decision, draft a letter to the provider, or reopen the request</p>
        </div>
        <History req={req} />
      </CardContent>
    </Card>
  );
}
