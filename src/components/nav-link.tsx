"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Header link that marks the current page for both eyes and screen readers. */
export function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  const active = usePathname() === href;
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className="text-muted-foreground text-sm transition-colors hover:text-foreground aria-[current=page]:text-foreground">
      {children}
    </Link>
  );
}
