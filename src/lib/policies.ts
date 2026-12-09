import type { AuthRequest, ClinicalFacts, CriterionResult, Outcome } from "./domain";

type Check = (f: ClinicalFacts) => { result: CriterionResult["result"]; evidence: string };
type Criterion = { id: string; text: string; check: Check };
export type Policy = { id: string; title: string; serviceCodes: string[]; criteria: Criterion[] };

const has = <K extends keyof ClinicalFacts>(f: ClinicalFacts, k: K): f is ClinicalFacts & Required<Pick<ClinicalFacts, K>> =>
  f[k] !== undefined;

const atLeast =
  (key: "conservativeTherapyWeeks" | "pdl1Percent", min: number, label: string): Check =>
  (f) =>
    !has(f, key)
      ? { result: "missing", evidence: `${label} not documented` }
      : { result: f[key] >= min ? "met" : "not_met", evidence: `${label}: ${f[key]}` };

const isTrue =
  (key: "priorImaging" | "symptomatic" | "priorEcg", label: string): Check =>
  (f) =>
    !has(f, key)
      ? { result: "missing", evidence: `${label} not documented` }
      : { result: f[key] ? "met" : "not_met", evidence: `${label}: ${f[key] ? "yes" : "no"}` };

/** Imaging after conservative care, unless red flags justify skipping the wait. */
const therapyOrRedFlags =
  (weeks: number): Check =>
  (f) =>
    f.redFlags
      ? { result: "met", evidence: "Red-flag symptoms documented, waiting period waived" }
      : atLeast("conservativeTherapyWeeks", weeks, "Weeks of conservative therapy")(f);

// shortcut: hand-written sample policies, a real system would load versioned medical-necessity guidelines
export const POLICIES: Policy[] = [
  {
    id: "POL-MRI-KNEE",
    title: "MRI of the knee",
    serviceCodes: ["73721"],
    criteria: [
      { id: "therapy", text: "6+ weeks of conservative therapy, or red-flag symptoms", check: therapyOrRedFlags(6) },
      { id: "xray", text: "Plain X-ray done first", check: isTrue("priorImaging", "Prior X-ray") },
    ],
  },
  {
    id: "POL-MRI-LSPINE",
    title: "MRI of the lumbar spine",
    serviceCodes: ["72148"],
    criteria: [
      { id: "therapy", text: "6+ weeks of conservative therapy, or red-flag symptoms", check: therapyOrRedFlags(6) },
    ],
  },
  {
    id: "POL-TKA",
    title: "Total knee replacement",
    serviceCodes: ["27447"],
    criteria: [
      { id: "therapy", text: "12+ weeks of conservative therapy", check: atLeast("conservativeTherapyWeeks", 12, "Weeks of conservative therapy") },
      {
        id: "oa-grade",
        text: "Severe osteoarthritis on imaging (Kellgren-Lawrence grade 3 or 4)",
        check: (f) =>
          f.kellgrenLawrenceGrade === undefined
            ? { result: "missing", evidence: "Imaging grade not documented" }
            : { result: f.kellgrenLawrenceGrade >= 3 ? "met" : "not_met", evidence: `K-L grade ${f.kellgrenLawrenceGrade}` },
      },
      {
        id: "bmi",
        text: "BMI under 40",
        check: (f) =>
          f.bmi === undefined
            ? { result: "missing", evidence: "BMI not documented" }
            : { result: f.bmi < 40 ? "met" : "not_met", evidence: `BMI ${f.bmi}` },
      },
    ],
  },
  {
    id: "POL-PEMBRO",
    title: "Pembrolizumab for non-small cell lung cancer",
    serviceCodes: ["J9271"],
    criteria: [
      { id: "pdl1", text: "PD-L1 expression of 1% or more", check: atLeast("pdl1Percent", 1, "PD-L1 %") },
      {
        id: "ecog",
        text: "ECOG performance status 0-2",
        check: (f) =>
          f.ecogStatus === undefined
            ? { result: "missing", evidence: "ECOG status not documented" }
            : { result: f.ecogStatus <= 2 ? "met" : "not_met", evidence: `ECOG ${f.ecogStatus}` },
      },
    ],
  },
  {
    id: "POL-CCTA",
    title: "Coronary CT angiography",
    serviceCodes: ["75574"],
    criteria: [
      { id: "symptoms", text: "Chest pain or equivalent symptoms", check: isTrue("symptomatic", "Symptoms") },
      { id: "ecg", text: "Resting ECG done first", check: isTrue("priorEcg", "Prior ECG") },
    ],
  },
];

export const findPolicy = (serviceCode: string) => POLICIES.find((p) => p.serviceCodes.includes(serviceCode));

export function evaluate(policy: Policy, req: AuthRequest): CriterionResult[] {
  return policy.criteria.map((c) => ({ id: c.id, text: c.text, ...c.check(req.facts) }));
}

/** Any gap asks for records first; a denial is only drafted when everything is documented. */
export function recommend(results: CriterionResult[]): Outcome {
  if (results.some((r) => r.result === "missing")) return "pend";
  if (results.some((r) => r.result === "not_met")) return "deny";
  return "approve";
}
