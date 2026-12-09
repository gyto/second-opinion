import type { Outcome, Priority, RequestStatus } from "./domain";
import type { ToolName } from "./events";

export const OUTCOME_LABEL: Record<Outcome, string> = {
  approve: "Approve",
  pend: "Pend, ask for more records",
  deny: "Deny (needs physician review)",
};
/** Approve is the ink accent, pend stays neutral, deny is the only red. */
export const OUTCOME_VARIANT = { approve: "default", pend: "outline", deny: "destructive" } as const satisfies Record<Outcome, string>;

export const STATUS_LABEL: Record<RequestStatus, string> = { pending: "Pending", decided: "Decided", manual_review: "Manual review" };
export const PRIORITY_LABEL: Record<Priority, string> = { urgent: "Urgent", routine: "Routine" };

export const TOOL_LABEL: Record<ToolName, string> = {
  list_queue: "Look at the queue",
  search_requests: "Search requests",
  get_request: "Read the request",
  get_coverage_policy: "Find the coverage policy",
  check_criteria: "Check each criterion",
  draft_determination: "Draft a decision",
};

export const age = (birthDate: string, now = new Date()) => {
  const b = new Date(birthDate);
  return now.getFullYear() - b.getFullYear() - (now < new Date(now.getFullYear(), b.getMonth(), b.getDate()) ? 1 : 0);
};

export const formatDate = (iso: string) =>
  new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "UTC" }).format(new Date(iso));
