// Generates seed.sql with made-up prior-auth requests (no real people).
// Usage: node scripts/seed.ts [count]  then apply it with wrangler (see package.json "db:seed").
import { writeFileSync } from "node:fs";
import type { AuthRequest, ClinicalFacts } from "../src/lib/domain";

const COUNT = Number(process.argv[2] ?? 120);

// Deterministic PRNG so every machine gets the same data.
let seed = 20261209;
const rand = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
/** UUID v4 format from the seeded generator, so record IDs (and URLs) are the same after every reseed. */
const uuid = () =>
  Array.from({ length: 32 }, (_, i) => (i === 12 ? "4" : i === 16 ? "89ab"[Math.floor(rand() * 4)] : Math.floor(rand() * 16).toString(16)))
    .join("")
    .replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, "$1-$2-$3-$4-$5");
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];
const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
/** Leaves a fact out 15% of the time, so some requests come in incomplete. */
const maybe = <T,>(v: T): T | undefined => (rand() < 0.15 ? undefined : v);

const GIVEN_F = ["Maria", "Linda", "Aisha", "Sofia", "Grace", "Olena", "Priya", "Hannah", "Rosa", "Emily", "Nadia", "Chloe", "Fatima", "Julia", "Mei"];
const GIVEN_M = ["James", "Robert", "Diego", "Andriy", "Kwame", "Michael", "Arjun", "Luis", "Daniel", "Omar", "Henry", "Mateo", "Ethan", "Victor", "Sam"];
const FAMILY = ["Nguyen", "Garcia", "Kowalski", "Okafor", "Smith", "Patel", "Johnson", "Moreno", "Kim", "Shevchenko", "Brown", "Haddad", "Rossi", "Clark", "Silva", "Novak", "Walker", "Ali", "Lopez", "Fischer"];
const PAYORS = [
  { payor: "Lakeshore Health Plan", plans: ["Gold PPO", "Silver HMO"] },
  { payor: "Prairie Mutual", plans: ["Medicare Advantage", "Choice Plus"] },
  { payor: "Riverbend Care", plans: ["Medicaid Managed Care", "Bronze EPO"] },
];
const PROVIDERS = ["Dr. A. Reyes, Orthopedics", "Dr. K. Osei, Family Medicine", "Dr. L. Chen, Oncology", "Dr. M. Brennan, Cardiology", "Dr. S. Iyer, Sports Medicine"];

type Scenario = { service: AuthRequest["service"]; diagnosis: AuthRequest["diagnosis"]; facts: () => ClinicalFacts };
const CPT = "http://www.ama-assn.org/go/cpt";
const ICD = "http://hl7.org/fhir/sid/icd-10-cm";
const SCENARIOS: Scenario[] = [
  {
    service: { system: CPT, code: "73721", display: "MRI knee without contrast" },
    diagnosis: { system: ICD, code: "M25.561", display: "Pain in right knee" },
    facts: () => ({ conservativeTherapyWeeks: maybe(int(1, 14)), priorImaging: maybe(rand() < 0.75), redFlags: rand() < 0.15 }),
  },
  {
    service: { system: CPT, code: "72148", display: "MRI lumbar spine without contrast" },
    diagnosis: { system: ICD, code: "M54.50", display: "Low back pain, unspecified" },
    facts: () => ({ conservativeTherapyWeeks: maybe(int(1, 12)), redFlags: rand() < 0.2 }),
  },
  {
    service: { system: CPT, code: "27447", display: "Total knee arthroplasty" },
    diagnosis: { system: ICD, code: "M17.11", display: "Primary osteoarthritis, right knee" },
    facts: () => ({ conservativeTherapyWeeks: maybe(int(6, 30)), kellgrenLawrenceGrade: maybe(int(2, 4)), bmi: maybe(int(24, 44)) }),
  },
  {
    service: { system: "https://www.cms.gov/medicare/coding/hcpcs", code: "J9271", display: "Pembrolizumab infusion" },
    diagnosis: { system: ICD, code: "C34.90", display: "Non-small cell lung cancer" },
    facts: () => ({ pdl1Percent: maybe(pick([0, 0, 5, 20, 50, 80])), ecogStatus: maybe(int(0, 3)) }),
  },
  {
    service: { system: CPT, code: "75574", display: "Coronary CT angiography" },
    diagnosis: { system: ICD, code: "R07.9", display: "Chest pain, unspecified" },
    facts: () => ({ symptomatic: maybe(rand() < 0.85), priorEcg: maybe(rand() < 0.8) }),
  },
];

const strip = (o: ClinicalFacts) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
const base = Date.UTC(2026, 11, 8);

const rows: AuthRequest[] = Array.from({ length: COUNT }, (_, i) => {
  const female = rand() < 0.5;
  const s = pick(SCENARIOS);
  const p = pick(PAYORS);
  const id = `PA-${1001 + i}`;
  return {
    _id: id,
    recordId: uuid(),
    patient: {
      resourceType: "Patient",
      id: `pt-${5001 + i}`,
      name: [{ given: [pick(female ? GIVEN_F : GIVEN_M)], family: pick(FAMILY) }],
      gender: female ? "female" : "male",
      birthDate: `${int(1942, 2004)}-${String(int(1, 12)).padStart(2, "0")}-${String(int(1, 28)).padStart(2, "0")}`,
    },
    coverage: { resourceType: "Coverage", subscriberId: `M${int(10000000, 99999999)}`, payor: p.payor, plan: pick(p.plans) },
    service: s.service,
    diagnosis: s.diagnosis,
    requestedBy: pick(PROVIDERS),
    priority: rand() < 0.2 ? "urgent" : "routine",
    submittedAt: new Date(base - int(0, 14 * 24 * 60) * 60_000).toISOString(),
    facts: strip(s.facts()),
    status: "pending",
  };
});

const q = (s: string) => `'${s.replaceAll("'", "''")}'`;
const sql = [
  "DELETE FROM auth_requests;",
  ...rows.map(
    (r) =>
      `INSERT INTO auth_requests (id, record_id, status, priority, submitted_at, doc) VALUES (${q(r._id)}, ${q(r.recordId)}, ${q(r.status)}, ${q(r.priority)}, ${q(r.submittedAt)}, ${q(JSON.stringify(r))});`,
  ),
].join("\n");
writeFileSync("seed.sql", sql + "\n");
console.log(`Wrote seed.sql with ${rows.length} requests`);
