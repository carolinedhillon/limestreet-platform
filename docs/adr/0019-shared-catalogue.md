# ADR 0019 — Shared catalogue and app setup page

Local and deployed Hubs previously had separate PostgreSQL registries, so an app registered on the deployed Hub did not appear locally. The deployed Control API is now the single catalogue.

The deployed API accepts a server-to-server bearer token configured as `CATALOGUE_API_TOKEN`. It must be at least 32 characters. The API compares SHA-256 digests in constant time. Only routes marked with `@catalogueToken()` accept the token: `GET` and `POST /api/v1/apps` and `DELETE /api/v1/apps/:id`. A wrong token is rejected with 401. Every other route ignores the header and uses the OIDC session, so the token cannot read releases or operations. The token carries no browser cookies, so the origin check that protects session writes does not apply.

A Control API configured with `CATALOGUE_UPSTREAM` and `CATALOGUE_UPSTREAM_TOKEN` skips its local registry table. It forwards catalogue list and register calls to the upstream API, with a 10-second timeout and redirects refused. It validates every upstream record before returning it. Upstream 400 and 409 responses pass through. Other failures return 502, and Operations reports the registry as unavailable. The upstream must be an HTTPS origin or an HTTP loopback origin.

Anyone holding the token can register applications without a named identity. Treat it as a deployment secret, rotate it by changing both sides, and replace it with per-developer OIDC tokens when actor-attributed audit lands.

Each catalogue entry links to `/catalogue/<app-id>/setup`. The Hub and the packaged runtime serve that route as the SPA. The page lists the commands for the app's profile and copies them on request. Its first command runs `scripts/setup-app.mjs`. The script creates the app repository next to the platform checkout, or reuses a clone whose manifest matches. For Business apps, it writes a local `.env` with a generated password and per-app ports, then starts the app database, migrates and builds. App code stays in its own repository; the platform repository holds only the catalogue entry.
