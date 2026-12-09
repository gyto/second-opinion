# 1. The agent follows a fixed plan; code checks criteria, the model only explains

Date: 2026-12-08 · Status: accepted

## Context
A review agent could let the model choose which tools to call and decide the outcome itself. In utilization review, the outcome must be repeatable and auditable: the same request and policy must always give the same suggestion, and a denial must never come from a model alone.

## Decision
The agent runs the same four tools in order (`get_request`, `get_coverage_policy`, `check_criteria`, `draft_determination`). Criteria are checked by plain TypeScript functions. The model (local Ollama, Cloudflare Workers AI, or none) only writes the rationale text, and is told not to change the outcome. Every run ends by asking a human to sign.

In the chat, what the reviewer asked for (a request ID, "next", "show the queue") is read from keywords, not by the model, for the same reason.

## Consequences
- Outcomes are deterministic and unit-tested; the model can be swapped or be offline (a template rationale is used) without changing any decision.
- The agent cannot handle requests outside the known policies; those go to manual review.
- The events still follow the AG-UI protocol, so a model-driven planner could replace the fixed plan later without changing the UI.
