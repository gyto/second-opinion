# 4. The chat speaks AG-UI events over server-sent events

Date: 2026-12-09 · Status: accepted

## Context
The assistant does several things in one turn: calls tools, streams text, and stops to ask for a signature. The browser has to show each step as it happens, not wait for one final answer. Libraries such as CopilotKit or the Vercel AI SDK do this, but they hide the protocol, and this project should show it.

## Decision
`POST /api/agent` takes the conversation (`RunAgentInput`) and answers with a stream of server-sent events. Each event is one member of a TypeScript discriminated union, `AgentEvent` in `src/lib/events.ts`, named after the AG-UI protocol: `RUN_STARTED`, `TOOL_CALL_START/ARGS/END/RESULT`, `TEXT_MESSAGE_START/CONTENT/END`, `CUSTOM` and `RUN_FINISHED`/`RUN_ERROR`. App-specific moments are `CUSTOM` events: `approval_required` (show the sign-off card) and `suggestions` (show quick replies). The client folds events into chat state with a reducer (`src/lib/chat-state.ts`), and each tool result has its own component (generative UI).

## Consequences
- Any AG-UI client could read the stream; swapping to CopilotKit later changes the client, not the agent.
- The server stops producing when the client is slow (backpressure through `pull()`) or leaves (the generator is closed on cancel).
- Hand-written: reconnecting a dropped stream is not supported yet.
