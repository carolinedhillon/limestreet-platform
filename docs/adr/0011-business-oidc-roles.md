# ADR 0011 — Business app identity and roles

Each Business app owns its OIDC client, PostgreSQL session state, and authorization decisions. The ID token conveys app roles through a configured array claim. The API grants reading to `business_reader` and reading and creation to `business_editor`. Anonymous calls receive HTTP 401. Signed-in callers without the required role receive HTTP 403.

Use authorization code flow with S256 PKCE, state, nonce, and ID token signature validation. Store one-time login state and opaque session digests in the app database. The browser receives HttpOnly, SameSite=Lax cookies scoped to the app's API path. Sign-out removes the session. The schema upgrade preserves existing notes.

This implementation and its identity-provider fixture run on loopback. It uses HTTP only with the configured loopback issuer and rejects production mode. An independent HTTPS origin, secure production cookies, and testing against the target identity provider are required for staging.
