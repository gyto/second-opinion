# 2. Entra ID sign-in written by hand in the Next.js backend-for-frontend

Date: 2026-12-08 · Status: accepted

## Context
Options were Auth.js, MSAL in the browser, or the OpenID Connect authorization-code flow written directly in Next.js route handlers. MSAL keeps tokens in the browser, where any injected script can read them.

## Decision
Three route handlers (`/api/auth/login`, `/callback`, `/logout`) run the authorization-code flow with PKCE, `state` and `nonce` against Microsoft Entra ID, using only `fetch` and `jose`. The ID token is verified on the server (signature via Entra's published keys, issuer, audience, expiry, nonce) and then dropped. The browser only gets our own short session token in an httpOnly cookie.

## Consequences
- No token is ever readable by browser JavaScript; every step of the flow is visible in about 120 lines.
- We own the security-sensitive code, so changes need care and the flow must be re-checked against Microsoft's documentation.
- No access token is kept, so the app cannot call Microsoft Graph or other APIs on the user's behalf. Add a token store if that becomes necessary.
