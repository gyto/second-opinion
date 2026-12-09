import { NextResponse, type NextRequest } from "next/server";
import { jwtVerify } from "jose";
import { exchangeCode, FLOW_COOKIE, verifyIdToken } from "@/lib/oidc";
import { createSessionToken, SESSION_COOKIE, sessionCookieOptions, sessionKey } from "@/lib/session";

/** Step 2: Microsoft redirects back here with ?code&state (or ?error). */
export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const fail = (reason: string) => new NextResponse(`Sign-in failed: ${reason}`, { status: 400 });

  if (params.get("error")) return fail(params.get("error_description") ?? params.get("error")!);
  const code = params.get("code");
  const flowCookie = req.cookies.get(FLOW_COOKIE)?.value;
  if (!code || !flowCookie) return fail("missing code or sign-in cookie, start again");

  try {
    const { payload: flow } = await jwtVerify<{ state: string; nonce: string; verifier: string }>(flowCookie, sessionKey());
    if (params.get("state") !== flow.state) return fail("state does not match");

    const idToken = await exchangeCode(code, flow.verifier, new URL("/api/auth/callback", req.url).toString());
    const user = await verifyIdToken(idToken, flow.nonce);

    const res = NextResponse.redirect(new URL("/", req.url));
    res.cookies.set(SESSION_COOKIE, await createSessionToken(user), sessionCookieOptions);
    res.cookies.delete({ name: FLOW_COOKIE, path: "/api/auth" });
    return res;
  } catch (err) {
    console.error("OIDC callback failed", err);
    return fail(err instanceof Error ? err.message : "unknown error");
  }
}
