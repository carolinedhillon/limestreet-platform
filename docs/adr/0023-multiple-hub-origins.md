# ADR 0023 — Multiple Hub origins

The Hub can be served under several explicitly allowlisted HTTPS hostnames. `HUB_ORIGIN` remains the primary origin for backwards compatibility, while `HUB_ADDITIONAL_ORIGINS` is a comma-separated list of additional origins.

An OIDC request resolves its effective origin from Azure Front Door's trusted `X-Forwarded-Host`, falling back to the configured internal request host. Only an exact configured protocol-and-host match is accepted. The pending login records that origin, so the callback cannot complete on a different hostname. OIDC callbacks, Google OAuth redirect URIs and mutation-origin checks use the effective origin. Authenticated sessions also record their origin and are rejected if their host-scoped cookie is presented through another configured hostname.

The packaged server keeps the original browser-facing host only after matching it against the allowlist. It then overwrites protocol and host headers for the loopback Control API with validated values. Unknown origins cannot become redirect targets or pass mutation checks.

Every configured origin must be registered with its identity and OAuth providers. Production rejects HTTP origins, and every entry must contain an origin only: no credentials, path, query or fragment.
