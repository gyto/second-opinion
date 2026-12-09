// FHIR-shaped records, trimmed to what the review needs.
// Field names follow FHIR R4 (Patient, Coverage, Claim with use = "preauthorization").

export type FhirPatient = {
  resourceType: "Patient";
  id: string;
  name: [{ given: string[]; family: string }];
  gender: "male" | "female";
  birthDate: string; // YYYY-MM-DD
};

export type FhirCoverage = {
  resourceType: "Coverage";
  subscriberId: string;
  payor: string;
  plan: string;
};

export type Coding = { system: string; code: string; display: string };

/** Clinical facts attached to a request. A missing key means the provider did not send it. */
export type ClinicalFacts = Partial<{
  conservativeTherapyWeeks: number;
  priorImaging: boolean;
  redFlags: boolean;
  bmi: number;
  kellgrenLawrenceGrade: number; // knee osteoarthritis severity, 0-4
  pdl1Percent: number;
  ecogStatus: number; // performance status, 0 (fully active) - 4
  symptomatic: boolean;
  priorEcg: boolean;
}>;

export type Priority = "routine" | "urgent";

export type Outcome = "approve" | "pend" | "deny";

export type RequestStatus = "pending" | "decided" | "manual_review";

export type Determination = {
  outcome: Outcome;
  rationale: string;
  signedBy: string;
  signedAt: string;
  /** True when the reviewer changed the agent's draft before signing. */
  editedDraft: boolean;
  draft: Draft;
  /** Which model wrote the draft's rationale. */
  model: string;
};

/** One prior-authorization request, stored as one document (patient and coverage embedded). */
export type AuthRequest = {
  _id: string; // request number people use, e.g. "PA-1001"
  recordId: string; // opaque ID used in URLs
  patient: FhirPatient;
  coverage: FhirCoverage;
  service: Coding; // CPT / HCPCS
  diagnosis: Coding; // ICD-10-CM
  requestedBy: string;
  priority: Priority;
  submittedAt: string;
  facts: ClinicalFacts;
  status: RequestStatus;
  /** The agent's latest draft, saved by the server when a run finishes. runId names the run that wrote it. */
  draft?: Draft & { model: string; runId: string };
  determination?: Determination;
  /** Earlier decisions, kept when a request is reopened. */
  history?: (Determination | { status: "manual_review" })[];
};

export type CriterionResult = {
  id: string;
  text: string;
  result: "met" | "not_met" | "missing";
  evidence: string;
};

export type Draft = {
  outcome: Outcome;
  criteria: CriterionResult[];
  rationale: string;
};

export const patientName = (p: FhirPatient) => `${p.name[0].given.join(" ")} ${p.name[0].family}`;
