# ADR 0003 — OIDC and Hub catalogue access

The Control API is the confidential OpenID Connect client. The Angular Hub uses the Control API through its own origin. The API uses issuer discovery and Authorization Code with PKCE, state and nonce. It verifies the ID token against issuer signing keys and checks the issuer, audience, expiry and nonce. The browser receives an opaque, signed session cookie. PostgreSQL stores session data and catalogue permissions. The API discards provider tokens after sign-in.

The identity provider emits an array named `limestreet_roles` in the ID token for this client. A `reader` may list applications. A `registrar` may list and register applications. The global API guard requires explicit policy metadata and denies ungranted access. The Hub uses API-reported permissions to open workspace pages and choose which actions to show. The public landing page is independent of the session API. Opening a workspace link in OIDC mode without a session shows a sign-in screen for the requested view.

Sessions expire after one hour and are replaced on successful sign-in. Permissions reflect the claims at sign-in. Signing out invalidates the Hub session. The identity provider may retain its own session. Secure cookies require HTTPS at the Hub origin and the reverse proxy must overwrite forwarded headers. Mutating requests in OIDC mode must supply the configured Hub origin.

The Control API and Hub development listeners bind to loopback. The explicit local development mode preserves the original loopback workflow and is rejected when `NODE_ENV=production`. Shared access still requires verification against the deployment's identity provider and reverse proxy, authorization lifecycle and audit design, and the documented pilot release gates.

The staging release archive packages the two built workspaces behind a portable same-origin launcher. A managed HTTPS ingress fronts the launcher, and the launcher forwards traffic to the loopback Control API. The issuer role claim is configured per deployment, with the standard Entra `roles` claim supported alongside the default custom claim. Runtime configuration stays outside the archive.
