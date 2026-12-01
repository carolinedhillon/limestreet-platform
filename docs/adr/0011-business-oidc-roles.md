# ADR 0011 — Business app identity and roles

Each Business app owns its OIDC client, PostgreSQL session state, and authorization decisions. The ID token conveys app roles through a configured array claim. The API grants reading to `business_reader` and reading and creation to `business_editor`. Anonymous calls receive HTTP 401. Signed-in callers without the required role receive HTTP 403.

Use authorization code flow with S256 PKCE, state, nonce, and ID token signature validation. Store one-time login state and opaque session digests in the app database. The browser receives HttpOnly, SameSite=Lax cookies scoped to the app's API path. Sign-out removes the session. The schema upgrade preserves existing notes.

Loopback development supports HTTP. Production requires a configured HTTPS app origin, TLS certificate and key, OIDC, and an HTTPS issuer. The runtime terminates TLS and checks the configured host and write origin. HTTPS session cookies use the `__Host-` prefix, Secure, HttpOnly and SameSite=Lax. The app defaults to a loopback listener and permits an explicit network bind only with HTTPS and OIDC.

The Business release builds independently and packages only the assets, runtime scripts, SQL migrations and dependency manifests. TLS material, OIDC credentials and database configuration are provided at runtime. Desktop Chrome exercises the packaged app with a local HTTPS identity fixture and an isolated PostgreSQL schema. Live staging access still requires the dedicated app hostname, database and client registration.
