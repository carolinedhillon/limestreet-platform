# ADR 0004 — Static reference release artifact

The first publishing slice builds the checked-in Discussion Studio experience as an independent release artifact. A build validates the v1alpha1 manifest, packages the explicitly selected static page, and records its source commit and SHA-256. GitHub Actions uploads the result for preview and verification.

Keep the release metadata outside the served site directory. Preview the static content on a separate origin from the Hub. Only the reference example uses this build path. Future application-repository builds need isolated workers and their own scoped credentials. The Azure staging adapter publishes verified bytes under `preview/<source-commit>/index.html`. These paths are write-once through the adapter. It checks the hosted bytes against the stored SHA-256 before promotion. Promotion updates a stable root page with Azure's ETag precondition, and the same write records the previous release for rollback. The adapter runs with an Entra-authenticated operator against a dedicated static website origin. That origin is public and reserved for the synthetic reference application. The Hub does not need storage credentials.

A durable deployment history and publisher permissions are future work. The reference adapter preserves a one-release rollback and keeps release files available at their preview URLs.
