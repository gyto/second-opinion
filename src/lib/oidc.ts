import "server-only";
import { createRemoteJWKSet, jwtVerify } from "jose";

/** Short-lived cookie that carries state, nonce and the PKCE verifier between login and callback. */
export const FLOW_COOKIE = "so_oidc";

/**
 * Microsoft Entra ID endpoints for one tenant. The same URLs are listed in the tenant's discovery document:
 * https://login.microsoftonline.com/{tenant}/v2.0/.well-known/openid-configuration
 */
export function entra() {
  const tenant = process.env.ENTRA_TENANT_ID!;
  const base = `https://login.microsoftonline.com/${tenant}`;
  return {
    clientId: process.env.ENTRA_CLIENT_ID!,
    clientSecret: process.env.ENTRA_CLIENT_SECRET!,
    issuer: `${base}/v2.0`,
    authorize: `${base}/oauth2/v2.0/authorize`,
    token: `${base}/oauth2/v2.0/token`,
    logout: `${base}/oauth2/v2.0/logout`,
    jwks: createRemoteJWKSet(new URL(`${base}/discovery/v2.0/keys`)),
  };
}

const base64url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export const randomToken = () => base64url(crypto.getRandomValues(new Uint8Array(32)));

/** PKCE: we keep the verifier, Entra gets its SHA-256 hash. Only whoever holds the verifier can redeem the code. */
export async function pkceChallenge(verifier: string) {
  return base64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
}

/** Step 3 of the flow: trade the one-time code for tokens, server to server. */
export async function exchangeCode(code: string, verifier: string, redirectUri: string) {
  const e = entra();
  const res = await fetch(e.token, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: e.clientId,
      client_secret: e.clientSecret,
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
    }),
  });
  const body = (await res.json()) as { id_token?: string; error?: string; error_description?: string };
  if (!res.ok || !body.id_token) throw new Error(body.error_description ?? body.error ?? `Token endpoint returned ${res.status}`);
  return body.id_token;
}

/** Step 4: trust the ID token only after checking Microsoft's signature, issuer, audience, expiry and our nonce. */
export async function verifyIdToken(idToken: string, nonce: string) {
  const e = entra();
  const { payload } = await jwtVerify<{ name?: string; preferred_username?: string; nonce?: string }>(idToken, e.jwks, {
    issuer: e.issuer,
    audience: e.clientId,
  });
  if (payload.nonce !== nonce) throw new Error("ID token nonce does not match");
  return { name: payload.name ?? payload.preferred_username ?? "Reviewer", email: payload.preferred_username };
}
