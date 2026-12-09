# 5. A signature is tied to the exact draft the reviewer saw

Date: 2026-12-09 · Status: accepted

## Context
The agent can write more than one draft for a request: the reviewer can press Regenerate, or open the same request in another tab. A signature must never be recorded against a draft the reviewer did not see.

## Decision
The server saves each draft with the run ID that wrote it. The sign-off card sends that run ID back with the signature (`signDecision` in `src/app/actions.ts`), and the server refuses if a newer draft has replaced it. In the chat, a new draft for the same request marks the older card as replaced, so only one card can be signed. Signing is a Server Action that checks the session again and validates the input with Zod; nothing the browser sends is trusted.

## Consequences
- The audit trail says which model wrote which draft, and whether the reviewer edited it before signing.
- Regenerate is safe to press at any time.
- A reviewer with two tabs open may be asked to review again in the older tab.
