import { NextResponse, type NextRequest } from "next/server";

// Optimistic check only: no cookie means "not signed in" and saves a round trip.
// The real check (signature, expiry) is getUser() in every page, route handler and server action.
export function proxy(req: NextRequest) {
  const entraOn = process.env.ENTRA_TENANT_ID && process.env.ENTRA_CLIENT_ID && process.env.ENTRA_CLIENT_SECRET;
  if (!entraOn || req.cookies.has("so_session")) return NextResponse.next();
  if (req.nextUrl.pathname.startsWith("/api/")) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  return NextResponse.redirect(new URL("/api/auth/login", req.url));
}

export const config = {
  matcher: ["/((?!api/auth|_next/static|_next/image|favicon.ico).*)"],
};
