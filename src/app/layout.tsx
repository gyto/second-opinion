import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Geist, Geist_Mono } from "next/font/google";
import { UserMenu } from "@/components/user-menu";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Second Opinion", template: "%s · Second Opinion" },
  description: "AI-assisted review of prior-authorization requests, with a human signature on every decision.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable}`}>
      <body className="min-h-screen">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-10 focus:rounded-md focus:bg-background focus:px-3 focus:py-2">
          Skip to content
        </a>
        <header className="border-b bg-card">
          <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
            <nav aria-label="Main" className="flex items-center gap-6">
              <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
                <span aria-hidden className="grid size-7 place-items-center rounded-md bg-primary text-sm text-primary-foreground">2°</span>
                Second Opinion
              </Link>
              <Link href="/" className="text-muted-foreground text-sm hover:text-foreground">Assistant</Link>
              <Link href="/queue" className="text-muted-foreground text-sm hover:text-foreground">Queue</Link>
            </nav>
            <Suspense fallback={null}>
              <UserMenu />
            </Suspense>
          </div>
        </header>
        <main id="main" className="mx-auto max-w-6xl px-4 py-6">
          {children}
        </main>
      </body>
    </html>
  );
}
