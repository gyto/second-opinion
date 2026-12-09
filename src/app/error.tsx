"use client";

import { Button } from "@/components/ui/button";

/** Error boundary for every page. Must be a Client Component because it offers a retry button. */
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div role="alert" className="space-y-3">
      <h1 className="text-2xl font-semibold">Something went wrong</h1>
      <p className="text-muted-foreground text-sm">{error.digest ? `Error reference: ${error.digest}` : error.message}</p>
      <Button onClick={reset}>Try again</Button>
    </div>
  );
}
