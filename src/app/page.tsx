import { Chat } from "@/components/chat";

/** The assistant. `?review=PA-1003` (from the queue) pre-fills the message box. */
export default async function AssistantPage({ searchParams }: PageProps<"/">) {
  const { review } = await searchParams;
  const id = typeof review === "string" && /^PA-\d{4}$/.test(review) ? review : null;
  return <Chat key={id ?? "new"} initialPrompt={id ? `Review ${id}` : ""} />;
}
