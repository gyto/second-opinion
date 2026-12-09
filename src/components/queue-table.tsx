"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { QueueRow } from "@/lib/db";
import { patientName, type RequestStatus } from "@/lib/domain";
import { formatDate, OUTCOME_LABEL, OUTCOME_VARIANT, PRIORITY_LABEL, STATUS_LABEL } from "@/lib/labels";

type Filter = RequestStatus | "all";
const FILTERS: Filter[] = ["pending", "decided", "manual_review", "all"];

const isFilter = (v: string | null): v is Filter => FILTERS.includes(v as Filter);

/**
 * Client Component: search and filter run in the browser, the 120 rows arrive once from the server.
 * Both live in the URL (?status=decided&q=knee), so a filtered view can be bookmarked, shared, and survives Back.
 */
export function QueueTable({ rows }: { rows: QueueRow[] }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const status = params.get("status");
  const filter: Filter = isFilter(status) ? status : "pending";
  // The box keeps its own state so typing stays instant; the URL follows it.
  const [query, setQuery] = useState(params.get("q") ?? "");

  function setParam(key: "status" | "q", value: string) {
    const next = new URLSearchParams(params);
    if (value && !(key === "status" && value === "pending")) next.set(key, value);
    else next.delete(key);
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: rows.length, pending: 0, decided: 0, manual_review: 0 };
    for (const r of rows) c[r.status]++;
    return c;
  }, [rows]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (filter === "all" || r.status === filter) &&
        (!q || r._id.toLowerCase().includes(q) || patientName(r.patient).toLowerCase().includes(q) || r.service.display.toLowerCase().includes(q)),
    );
  }, [rows, filter, query]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ToggleGroup type="single" variant="outline" size="sm" aria-label="Filter by status" value={filter} onValueChange={(v) => v && setParam("status", v)}>
          {FILTERS.map((f) => (
            <ToggleGroupItem key={f} value={f} className="gap-2 px-3">
              {f === "all" ? "All" : STATUS_LABEL[f]} <span className="text-muted-foreground font-mono text-xs tabular-nums">{counts[f]}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <Input type="search" aria-label="Search by patient, request ID or service" placeholder="Search" className="w-60" value={query} onChange={(e) => {
            setQuery(e.target.value);
            setParam("q", e.target.value.trim());
          }} />
      </div>

      <div className="rounded-xl border bg-card px-2">
        <Table>
          <TableCaption className="sr-only">Prior-authorization requests</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Request</TableHead>
              <TableHead>Patient</TableHead>
              <TableHead>Service</TableHead>
              <TableHead>Plan</TableHead>
              <TableHead>Priority</TableHead>
              <TableHead>Submitted (UTC)</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.map((r) => (
              <TableRow key={r._id} className="relative">
                <TableCell className="font-mono text-xs">
                  {/* The link covers the whole row, so the row is clickable but stays one tab stop. */}
                  <Link href={`/reviews/${r.recordId}`} className="after:absolute after:inset-0 focus-visible:underline">{r._id}</Link>
                </TableCell>
                <TableCell className="font-medium">{patientName(r.patient)}</TableCell>
                <TableCell>{r.service.display}</TableCell>
                <TableCell className="text-muted-foreground">{r.coverage.payor}</TableCell>
                <TableCell>
                  {r.priority === "urgent" ? <span className="text-destructive font-medium">{PRIORITY_LABEL.urgent}</span> : <span className="text-muted-foreground">{PRIORITY_LABEL.routine}</span>}
                </TableCell>
                <TableCell className="text-muted-foreground tabular-nums">{formatDate(r.submittedAt)}</TableCell>
                <TableCell>
                  {r.outcome ? <Badge variant={OUTCOME_VARIANT[r.outcome]}>{OUTCOME_LABEL[r.outcome]}</Badge> : <span className="text-muted-foreground">{STATUS_LABEL[r.status]}</span>}
                </TableCell>
              </TableRow>
            ))}
            {visible.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} className="text-muted-foreground py-10 text-center">No requests match.</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <p className="text-muted-foreground text-sm" aria-live="polite">Showing {visible.length} of {rows.length} requests.</p>
    </div>
  );
}

const SKELETON_WIDTHS = ["w-14", "w-28", "w-44", "w-24", "w-12", "w-24", "w-14"];

/** Same frame as the table, so nothing jumps when the rows arrive. */
export function QueueTableSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true">
      <p className="sr-only" role="status">Loading requests</p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Skeleton className="bg-muted h-9 w-[25rem]" />
        <Skeleton className="bg-muted h-9 w-60" />
      </div>
      <div className="rounded-xl border bg-card px-2">
        <Table>
          <TableHeader>
            <TableRow>
              {["Request", "Patient", "Service", "Plan", "Priority", "Submitted (UTC)", "Status"].map((h) => <TableHead key={h}>{h}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: 10 }, (_, i) => (
              <TableRow key={i}>
                {SKELETON_WIDTHS.map((w, j) => (
                  <TableCell key={j}>
                    <Skeleton className={`bg-muted h-4 ${w}`} />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
