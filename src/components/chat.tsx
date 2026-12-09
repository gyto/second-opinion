"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import { ArrowUp, Square } from "lucide-react";
import { signDecision, rejectDraft } from "@/app/actions";
import { ApprovalForm, type Closed } from "@/components/approval-form";
import { StepItem } from "@/components/tool-step";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { chatReducer, initialChat, openApproval, toMessages, type ChatItem } from "@/lib/chat-state";
import { readEvents } from "@/lib/events";
import { OUTCOME_LABEL, OUTCOME_VARIANT } from "@/lib/labels";

const STORAGE_KEY = "second-opinion:chat";
const SUGGESTIONS = ["Show the queue", "Review the next urgent request", "What can I ask?"];
const closedNote = (requestId: string, c: Closed) =>
  c.status === "signed"
    ? `Signed${c.edited ? " with your edits" : ""}: ${OUTCOME_LABEL[c.outcome]}. ${requestId} is closed. Say "next" for the next one.`
    : `Draft rejected. ${requestId} moved to manual review. Say "next" for the next one.`;

/**
 * The assistant screen, AG-UI style: a conversation and one text box.
 * Each send POSTs the conversation to /api/agent and folds the streamed events into the thread.
 */
export function Chat({ initialPrompt = "", autoSend = false }: { initialPrompt?: string; autoSend?: boolean }) {
  const [state, dispatch] = useReducer(chatReducer, initialChat);
  const [draft, setDraft] = useState(autoSend ? "" : initialPrompt);
  const threadId = useRef("");
  const asked = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const pendingApproval = openApproval(state);

  // The conversation survives moving between pages (kept for this browser tab only).
  // Read after hydration, not during render: the server has no sessionStorage, so reading it
  // while rendering would make the browser's first render differ from the server HTML.
  useEffect(() => {
    let saved: { threadId: string; items: ChatItem[] } | null = null;
    try {
      saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "null");
    } catch {}
    threadId.current = saved?.threadId ?? crypto.randomUUID();
    if (saved?.items?.length) dispatch({ type: "restore", items: saved.items });
    // asked: React Strict Mode runs mount effects twice in development; the ref survives, so we ask once.
    if (autoSend && initialPrompt && !asked.current) {
      asked.current = true;
      // Clear ?ask= first so a refresh doesn't ask again.
      window.history.replaceState(null, "", "/");
      send(initialPrompt, saved?.items ?? []);
    }
    // Runs once on mount by design; `send` and the props are read at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (threadId.current) sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ threadId: threadId.current, items: state.items }));
  }, [state.items]);

  function newChat() {
    abortRef.current?.abort();
    threadId.current = crypto.randomUUID();
    dispatch({ type: "restore", items: [] });
  }
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [state.items]);

  // shortcut: a run keeps going if you leave the page mid-stream (only Stop aborts it); abort on unmount once runs are resumable.
  async function send(text: string, history: ChatItem[] = state.items) {
    text = text.trim();
    if (!text || state.running) return;
    setDraft("");

    // While a sign-off card is open, a typed "sign" or "reject" answers it ("approve" would be ambiguous: the draft may be a denial).
    // The whole message must be the command: "yes, but explain first" must not sign a decision.
    if (pendingApproval && /^sign( it)?[.!]?$/i.test(text)) return quickClose(text, "sign");
    if (pendingApproval && /^reject( it)?[.!]?$/i.test(text)) return quickClose(text, "reject");

    const id = crypto.randomUUID();
    dispatch({ type: "send", id, text });
    const abort = (abortRef.current = new AbortController());
    try {
      // fetch + a stream reader, not EventSource: EventSource can only send GET requests.
      const res = await fetch("/api/agent", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ threadId: threadId.current, runId: crypto.randomUUID(), messages: [...toMessages({ items: history, running: false }), { id, role: "user", content: text }] }),
        signal: abort.signal,
      });
      if (!res.ok || !res.body) {
        const { error } = (await res.json().catch(() => ({}))) as { error?: string };
        return dispatch({ type: "fail", message: error ?? `Request failed (${res.status})` });
      }
      for await (const event of readEvents(res.body)) dispatch({ type: "event", event });
    } catch (err) {
      dispatch({ type: "fail", message: abort.signal.aborted ? "Stopped." : err instanceof Error ? err.message : "Connection lost" });
    }
  }

  async function quickClose(text: string, how: "sign" | "reject") {
    const a = pendingApproval!;
    dispatch({ type: "send", id: crypto.randomUUID(), text });
    const result = how === "sign" ? await signDecision(a.requestId, a.runId, { outcome: a.draft.outcome, rationale: a.draft.rationale }) : await rejectDraft(a.requestId);
    if (!result.ok) return dispatch({ type: "fail", message: result.error });
    const closed: Closed = how === "sign" ? { status: "signed", outcome: a.draft.outcome, edited: false } : { status: "rejected" };
    dispatch({ type: "closed", approvalId: a.id, ...closed, note: closedNote(a.requestId, closed) });
  }

  return (
    <div className="flex h-[calc(100vh-7.5rem)] flex-col">
      <div role="log" aria-label="Conversation" aria-relevant="additions" className="mx-auto w-full max-w-3xl flex-1 space-y-3 overflow-y-auto pb-6">
        {state.items.length > 0 && (
          <div className="flex justify-end">
            <Button variant="ghost" size="sm" onClick={newChat} disabled={state.running}>New conversation</Button>
          </div>
        )}
        {state.items.length === 0 && (
          <div className="mx-auto mt-16 max-w-md text-center">
            <h1 className="text-3xl font-medium">What should we review</h1>
            <p className="text-muted-foreground mt-3 text-[15px]">I check prior-authorization requests against their coverage policy and draft a decision. Nothing is sent until you sign it.</p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              {SUGGESTIONS.map((s) => (
                <Button key={s} variant="outline" size="sm" onClick={() => send(s)}>{s}</Button>
              ))}
            </div>
          </div>
        )}
        {state.items.map((item, i) =>
          item.kind === "user" ? (
            <p key={item.id} className="ml-auto w-fit max-w-[75%] rounded-xl rounded-tr-sm bg-accent px-4 py-2 text-[15px]">{item.text}</p>
          ) : (
            // Assistant turns sit on the left; the avatar shows once at the start of each turn.
            <div key={item.id} className="flex gap-3">
              {state.items[i - 1]?.kind === "assistant" || state.items[i - 1]?.kind === "tool" || state.items[i - 1]?.kind === "approval" ? (
                <span aria-hidden className="w-7 shrink-0" />
              ) : (
                <Avatar className="size-7 shrink-0" aria-hidden>
                  <AvatarFallback className="bg-primary text-[11px] text-primary-foreground">SO</AvatarFallback>
                </Avatar>
              )}
              <div className="min-w-0 max-w-[85%] flex-1">
                <Item item={item} running={state.running} onPrompt={send} onClosed={(a, c) => dispatch({ type: "closed", approvalId: a.id, ...c, note: closedNote(a.requestId, c) })} />
              </div>
            </div>
          ),
        )}
        {state.running && <p className="text-muted-foreground pl-10 text-sm" role="status">Working</p>}
        <div ref={endRef} />
      </div>

      <form
        className="relative mx-auto w-full max-w-3xl"
        onSubmit={(e) => {
          e.preventDefault();
          send(draft);
        }}
      >
        <label htmlFor="prompt" className="sr-only">Message the assistant</label>
        <Textarea
          id="prompt"
          rows={2}
          value={draft}
          autoFocus
          placeholder={pendingApproval ? 'Type "sign" or "reject", or use the card above' : 'Ask me to "review the next urgent request"'}
          className="min-h-14 resize-none rounded-xl bg-card pr-14 shadow-[0_1px_2px_rgba(0,0,0,0.05)]"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send(draft);
            }
          }}
        />
        {state.running ? (
          <Button type="button" size="icon" variant="secondary" className="absolute right-2 bottom-2" aria-label="Stop" onClick={() => abortRef.current?.abort()}>
            <Square />
          </Button>
        ) : (
          <Button type="submit" size="icon" className="absolute right-2 bottom-2" aria-label="Send" disabled={!draft.trim()}>
            <ArrowUp />
          </Button>
        )}
      </form>
    </div>
  );
}

type Approval = Extract<ChatItem, { kind: "approval" }>;

function Item({ item, running, onPrompt, onClosed }: { item: ChatItem; running: boolean; onPrompt: (t: string) => void; onClosed: (a: Approval, c: Closed) => void }) {
  switch (item.kind) {
    case "user":
      return null; // rendered on the right by Chat
    case "assistant":
      return item.error ? (
        <Alert variant="destructive">
          <AlertDescription>{item.text}</AlertDescription>
        </Alert>
      ) : (
        <p className="w-fit rounded-xl rounded-tl-sm border bg-card px-4 py-2 text-[15px] leading-relaxed">{item.text}</p>
      );
    case "tool":
      return <StepItem step={item} onPrompt={onPrompt} />;
    case "suggestions":
      // With hints it is a list of commands: each one a button to try, and a line on what it does.
      if (item.options.some((o) => o.hint))
        return (
          <ul className="divide-y rounded-lg border bg-card text-sm" aria-label="Things you can ask">
            {item.options.map((o) => (
              <li key={o.prompt} className="grid items-center gap-x-4 gap-y-1 px-3 py-2.5 sm:grid-cols-[14.75rem_1fr]">
                <Button variant="outline" size="sm" className="justify-self-start" onClick={() => onPrompt(o.prompt)}>{o.label}</Button>
                <span className="text-muted-foreground">{o.hint}</span>
              </li>
            ))}
          </ul>
        );
      return (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Suggested replies">
          {item.options.map((o) => (
            <Button key={o.prompt} variant="outline" size="sm" onClick={() => onPrompt(o.prompt)}>{o.label}</Button>
          ))}
        </div>
      );
    case "approval":
      return item.status === "open" ? (
        // Regenerate runs the review again: the criteria come out the same, the model writes a new rationale.
        <ApprovalForm requestId={item.requestId} runId={item.runId} draft={item.draft} model={item.model} onClosed={(c) => onClosed(item, c)} onRegenerate={running ? undefined : () => onPrompt(`Regenerate the draft for ${item.requestId}`)} />
      ) : item.status === "replaced" ? (
        <p className="text-muted-foreground text-sm">Draft for {item.requestId} replaced by a new one below.</p>
      ) : (
        // Signature detail: a signed case reads like a signed form, an ink rule under the decision.
        <p className="flex w-fit items-center gap-3 border-b border-primary/40 pb-1 text-sm">
          <span className="text-muted-foreground font-mono text-xs">{item.requestId}</span>
          {item.outcome ? <Badge variant={OUTCOME_VARIANT[item.outcome]}>{OUTCOME_LABEL[item.outcome]}</Badge> : <Badge variant="outline">Manual review</Badge>}
          <span className="text-muted-foreground text-xs">{item.outcome ? "Signed" : "Draft rejected"}</span>
        </p>
      );
  }
}
