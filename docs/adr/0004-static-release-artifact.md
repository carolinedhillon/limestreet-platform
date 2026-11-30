# ADR 0004 — Static reference release artifact

The first publishing slice builds the checked-in Discussion Studio experience as an independent release artifact. A build validates the v1alpha1 manifest, packages the explicitly selected static page, and records its source commit and SHA-256. GitHub Actions uploads the result for preview and verification.

Keep the release metadata outside the served site directory. Preview the static content on a separate origin from the Hub. Only the reference example uses this build path. Future application-repository builds need isolated workers and their own scoped credentials. Hosted preview, release promotion and rollback depend on a hosting adapter and a durable release registry.
