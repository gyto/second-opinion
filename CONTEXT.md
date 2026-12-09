# Second Opinion: glossary

**Request** (prior-authorization request)
: A provider asks the patient's health plan to approve a service (an MRI, a surgery, a drug) before it happens. It names one patient, one coverage, one service and one diagnosis, plus the clinical information the provider chose to send.

**Request number** and **record ID**
: The request number (PA-1061) is what people say and type. The record ID is an opaque identifier used only in links. Both point to the same request.

**Reviewer**
: The person (usually a utilization-review nurse) who decides a request. Only a reviewer can close a request.

**Policy** (coverage policy)
: The plan's written rules for one kind of service. A policy is a list of criteria.

**Criterion result**
: How one criterion stands for one request: **met**, **not met**, or **missing** (the provider did not send the information needed to judge it). Missing is not the same as not met.

**Outcome**
: What a decision says: **approve**, **pend** (ask the provider for missing records, decide later), or **deny**. A denial always needs a physician reviewer's confirmation.

**Assistant**
: The conversation the reviewer works in. The reviewer asks; the assistant looks things up, runs reviews, and asks the reviewer to sign.

**Agent run**
: One pass of the AI agent over one request. It reads the request, finds the policy, checks each criterion, and writes a draft. It never closes a request.

**Draft**
: The agent's suggested outcome, its criterion results and a written rationale. A draft has no effect until a reviewer signs it.

**Signature**
: The reviewer's act of accepting a draft, as written or after editing it. Signing closes the request with a **decision**.

**Decision** (determination)
: The signed outcome and rationale, with who signed, when, which model wrote the draft, and whether the reviewer edited it.

**Manual review**
: The reviewer rejects the draft and takes the case over without the agent. The request leaves the queue with no decision attached.

**Reopen**
: Putting a closed request back in the queue. Its decision is not erased; it moves to the request's history.

**Queue**
: All requests, urgent first, then oldest first. A request is **pending** until it is decided or sent to manual review.

**Regenerate**
: Asking the agent for a new draft of the same request. The criteria come out the same; the model writes a new rationale. The older draft can no longer be signed.

**Suggested replies**
: Buttons the assistant offers after a turn (explain, draft a letter, reopen). Pressing one sends its text as if the reviewer typed it.

**Demo mode**
: Running without Entra ID: everyone is "Demo Reviewer". On by default in local development; in production only with `DEMO_MODE=1`.
