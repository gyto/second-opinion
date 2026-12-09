import { NextResponse, type NextRequest } from "next/server";
import { entra } from "@/lib/oidc";
import { entraConfigured, SESSION_COOKIE } from "@/lib/session";

/** Clears our session, then ends the Microsoft session too. POST so another site can't log you out with a link. */
export async function POST(req: NextRequest) {
  const home = new URL("/", req.url);
  const target = entraConfigured()
    ? `${entra().logout}?${new URLSearchParams({ post_logout_redirect_uri: home.toString() })}`
    : home;
  const res = NextResponse.redirect(target, 303);
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
