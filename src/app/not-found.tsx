import Link from "next/link";

export default function NotFound() {
  return (
    <div className="space-y-2">
      <h1 className="text-2xl font-semibold">Request not found</h1>
      <Link href="/queue" className="text-primary hover:underline">Back to the queue</Link>
    </div>
  );
}
