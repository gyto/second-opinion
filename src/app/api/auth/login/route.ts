import { NextResponse, type NextRequest } from "next/server";
import { SignJWT } from "jose";
import { entra, FLOW_COOKIE, pkceChallenge, randomToken } from "@/lib/oidc";
import { demoMode, entraConfigured, sessionKey } from "@/lib/session";

/** Step 1: send the browser to Microsoft with a fresh state, nonce and PKCE challenge. */
export async function GET(req: NextRequest) {
  if (demoMode()) return NextResponse.redirect(new URL("/", req.url));
  if (!entraConfigured()) return new NextResponse("Sign-in is not configured. Set the ENTRA_ secrets, or DEMO_MODE=1 for a public demo.", { status: 503 });
  const e = entra();
  const state = randomToken(); // ties the callback to this browser (stops login CSRF)
  const nonce = randomToken(); // ties the ID token to this login (stops token replay)
  const verifier = randomToken(); // PKCE secret, never leaves the server

  const url = new URL(e.authorize);
  url.search = new URLSearchParams({
    client_id: e.clientId,
    response_type: "code",
    response_mode: "query",
    redirect_uri: new URL("/api/auth/callback", req.url).toString(),
    scope: "openid profile email",
    state,
    nonce,
    code_challenge: await pkceChallenge(verifier),
    code_challenge_method: "S256",
  }).toString();

  // Signed so the browser can carry it but not change it.
  const flow = await new SignJWT({ state, nonce, verifier }).setProtectedHeader({ alg: "HS256" }).setExpirationTime("10m").sign(sessionKey());
  const res = NextResponse.redirect(url);
  res.cookies.set(FLOW_COOKIE, flow, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/auth", maxAge: 600 });
  return res;
}
