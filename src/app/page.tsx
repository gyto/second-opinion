import { Chat } from "@/components/chat";

const requestNumber = (v: string | string[] | undefined) => (typeof v === "string" && /^PA-\d{4}$/.test(v) ? v : null);

/**
 * The assistant. From a request page:
 * `?review=PA-1003` pre-fills "Review PA-1003"; `?ask=PA-1003` sends "Tell me about PA-1003" straight away.
 */
export default async function AssistantPage({ searchParams }: PageProps<"/">) {
  const params = await searchParams;
  const review = requestNumber(params.review);
  const ask = requestNumber(params.ask);
  if (ask) return <Chat key={`ask-${ask}`} initialPrompt={`Tell me about ${ask}`} autoSend />;
  return <Chat key={review ?? "new"} initialPrompt={review ? `Review ${review}` : ""} />;
}
