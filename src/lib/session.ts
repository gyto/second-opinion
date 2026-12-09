import "server-only";
import { cookies } from "next/headers";
import { jwtVerify, SignJWT } from "jose";

export type User = { name: string; email?: string; demo: boolean };

export const SESSION_COOKIE = "so_session";
const SESSION_HOURS = 8;

/** Without Entra settings the app runs in demo mode: no sign-in, a fixed demo reviewer. */
export const entraConfigured = () =>
  Boolean(process.env.ENTRA_TENANT_ID && process.env.ENTRA_CLIENT_ID && process.env.ENTRA_CLIENT_SECRET);

export function sessionKey() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET must be set to at least 32 characters");
  return new TextEncoder().encode(secret);
}

/** Our own short session token (HS256), stored in an httpOnly cookie. Entra's tokens never reach the browser. */
export async function createSessionToken(user: Omit<User, "demo">) {
  return new SignJWT({ name: user.name, email: user.email })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_HOURS}h`)
    .sign(sessionKey());
}

export const sessionCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: SESSION_HOURS * 3600,
};

/** The signed-in reviewer, or null. Checks the signature every time: this is the real auth check. */
export async function getUser(): Promise<User | null> {
  if (!entraConfigured()) return { name: "Demo Reviewer", demo: true };
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify<{ name: string; email?: string }>(token, sessionKey(), { algorithms: ["HS256"] });
    return { name: payload.name, email: payload.email, demo: false };
  } catch {
    return null;
  }
}
