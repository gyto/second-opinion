<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/logo-dark.svg">
  <img src="docs/brand/logo.svg" alt="Second Opinion" width="360">
</picture>

# Second Opinion

An AI-assisted review queue for prior-authorization requests, where **nothing is decided without a human signature**.

**Live:** [second-opinion.gyto23.workers.dev](https://second-opinion.gyto23.workers.dev/) (sign-in required)

![A review in the chat: the agent's steps, its draft, and the sign-off card](docs/screenshots/review.png)

The main screen is a conversation with an assistant. Ask it to "show the queue", "find Victor" (close spellings count), "review the next urgent request" or "review PA-1003". The agent streams its work into the conversation: it reads the request, finds the coverage policy, checks each criterion (met, not met, or missing information), and drafts a decision with a written rationale. Then it stops and puts a sign-off card in the conversation. The reviewer signs the draft as written, edits it first, or rejects it and reviews the case by hand, with the card's buttons or by typing "sign" or "reject". Every decision records who signed, which model drafted it, and whether the draft was changed.

A separate Queue page lists every request with filters and search (kept in the URL, so a filtered view can be shared). A request's page shows its signed decision; **Ask in chat** opens the assistant about it, which answers with options: explain the decision, draft a letter to the provider (written by the model), or reopen the request (the old decision stays in its history).

All patients and requests are generated test data.

## Features

- **Agent chat, AG-UI style.** The browser POSTs the conversation to `/api/agent`; the server answers with [AG-UI](https://docs.ag-ui.com) events over Server-Sent Events ([ADR 4](docs/adr/0004-ag-ui-events-over-sse.md)). Each tool call appears in the conversation as it happens, and the rationale types itself out.
- **Human in the loop.** The run always ends with a sign-off form (React Hook Form + Zod, validated again on the server). Regenerate asks for a new draft; a signature is always tied to the draft you saw ([ADR 5](docs/adr/0005-sign-off-tied-to-the-draft.md)).
- **Repeatable outcomes.** Criteria are checked by code; the language model only writes the explanation (see [ADR 1](docs/adr/0001-fixed-plan-agent.md)).
- **Any model.** A local model through [Ollama](https://ollama.com), Cloudflare Workers AI when deployed, or a scripted agent with no model at all ([ADR 6](docs/adr/0006-model-providers-and-fallback.md)).
- **Microsoft Entra ID sign-in**, written by hand as a backend-for-frontend: tokens never reach the browser ([ADR 2](docs/adr/0002-oidc-in-the-bff.md)). Without Entra settings it runs in demo mode.
- **Shareable links.** Unguessable record IDs in review URLs, and queue filters kept in the address bar ([ADR 7](docs/adr/0007-record-ids-and-url-state.md)).
- **Accessible.** Keyboard-only use, labelled controls, live-region progress for screen readers, skip link. Automated WCAG 2.2 AA checks (axe) run in light and dark mode.
- **Runs on Cloudflare**: Next.js on Workers via OpenNext, data in D1 ([ADR 3](docs/adr/0003-d1-json-documents.md)).

## Screenshots

| Queue | Search and help |
| --- | --- |
| ![Review queue with status filters and search](docs/screenshots/queue.png) | ![Finding a patient by name, then the list of things you can ask](docs/screenshots/help.png) |

Dark mode follows the system setting:

![A review in dark mode](docs/screenshots/review-dark.png)

## How it works

```mermaid
sequenceDiagram
  participant B as Browser
  participant N as Next.js (BFF on Workers)
  participant D as D1
  participant M as Model (Ollama / Workers AI)
  B->>N: POST /api/agent {threadId, runId, messages: "review PA-1001"}
  N-->>B: RUN_STARTED
  N->>D: load request
  loop four tools
    N-->>B: TOOL_CALL_START / ARGS / END / RESULT
  end
  N->>M: write rationale
  M-->>N: tokens
  N-->>B: TEXT_MESSAGE_CONTENT (streamed)
  N->>D: save draft
  N-->>B: CUSTOM approval_required (sign-off card), RUN_FINISHED
  B->>N: Server Action signDecision (card button or typed "approve")
  N->>D: close request with the signed decision
```

## Run it locally

Needs Node.js 22+.

```bash
yarn install
cp .env.example .env.local      # then edit it, see below
yarn db:migrate   # creates the local D1 database (a SQLite file in .wrangler/)
yarn db:seed   # loads 120 generated requests (run again any time to reset)
yarn dev   # http://localhost:3000
```

### Local model (optional)

1. Install Ollama from [ollama.com](https://ollama.com) and start it.
2. `ollama pull qwen3:8b` (about 5 GB; needs roughly 8 GB of free memory).
3. In `.env.local` set `LLM_PROVIDER=ollama`.

Leave `LLM_PROVIDER` empty to use the scripted agent. If the model is unreachable during a run, the agent falls back to the scripted rationale and says so.

### Microsoft Entra ID sign-in (optional)

1. [Entra admin center](https://entra.microsoft.com) → App registrations → New registration. Supported accounts: this directory only. Redirect URI: **Web**, `http://localhost:3000/api/auth/callback`. Then, under Authentication, add `http://localhost:3000/` as a second Web redirect URI: Microsoft only sends you back after sign-out to an address on this list.
2. Certificates & secrets → New client secret.
3. In `.env.local` set `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET`, and `SESSION_SECRET` (`openssl rand -base64 32`).

With those empty, the app runs as "Demo Reviewer" without sign-in. A production build (`yarn preview`, `yarn deploy`) refuses to do that unless you set `DEMO_MODE=1`, so a deploy that forgot its secrets stays locked instead of open to everyone.

## Deploy to Cloudflare

```bash
npx wrangler login
npx wrangler d1 create second-opinion          # put its database_id in wrangler.jsonc (answer "no" if it offers to add a binding; DB already exists)
npx wrangler d1 migrations apply second-opinion --remote
node scripts/seed.ts && npx wrangler d1 execute second-opinion --remote --file seed.sql
npx wrangler secret put ENTRA_TENANT_ID        # and ENTRA_CLIENT_ID, ENTRA_CLIENT_SECRET, SESSION_SECRET
yarn deploy
```

Deployed, the app uses Workers AI (`LLM_PROVIDER=workers-ai` in `wrangler.jsonc`). Add `https://<your-domain>/api/auth/callback` and `https://<your-domain>/` as redirect URIs in the Entra app. `yarn preview` runs the production build locally in the Workers runtime.

## Tests

```bash
yarn test   # Vitest + React Testing Library: agent, SSE parser, reducer, sign-off form
yarn e2e   # Playwright: chat → review → sign or reject (demo mode, scripted agent)
```

## Where things are

| Path | What |
| --- | --- |
| `src/app/page.tsx`, `src/components/chat.tsx` | Assistant screen: conversation, message box, Stop button |
| `src/lib/chat-state.ts` | Reducer from AG-UI events to conversation items |
| `src/components/tool-step.tsx` | Tool calls in the conversation, one view per tool (generative UI) |
| `src/components/approval-form.tsx` | Sign-off card: sign, edit or reject (React Hook Form + Zod) |
| `src/app/actions.ts` | Server Actions that sign or reject |
| `src/app/api/agent/route.ts` | AG-UI endpoint: validates the input, streams SSE (Route Handler) |
| `src/lib/assistant.ts` | One assistant turn: works out what was asked, then acts |
| `src/app/queue/page.tsx`, `src/components/queue-table.tsx` | Queue page (Server Component + Suspense) with filter and search |
| `src/app/reviews/[id]/page.tsx` | Request details and its signed decision; `loading.tsx` skeleton |
| `src/lib/agent.ts` | The agent: four tools, then a draft |
| `src/lib/events.ts` | AG-UI event types (discriminated union), SSE encode and parse |
| `src/lib/llm.ts` | Ollama, Workers AI and scripted writers |
| `src/lib/policies.ts` | Coverage policies and criteria checks |
| `src/lib/domain.ts` | FHIR-shaped types |
| `src/lib/oidc.ts`, `src/lib/session.ts`, `src/app/api/auth/*` | Entra ID sign-in and session cookie |
| `src/proxy.ts` | Redirects signed-out visitors to sign-in |
| `src/lib/db.ts`, `migrations/`, `scripts/seed.ts` | D1 access, schema, test data |
| `CONTEXT.md`, `docs/adr/` | Glossary and design decisions |

UI components in `src/components/ui` are the official [shadcn/ui](https://ui.shadcn.com) components (new-york style, Radix + Tailwind). Add more with `npx shadcn@latest add <name>`.
