# ADR 0005 — GitHub Actions staging delivery

The foundation branch carries the Azure staging pipeline. CI builds and tests the workspaces and uploads a commit-scoped package. The deployment job builds the portable OCI image and uses its registry digest for the Container App revision. It verifies revision readiness, OIDC health and anonymous release access denial.

Azure authentication uses a dedicated federated identity tied to the foundation branch. Its assignments cover the existing staging registry and the existing staging app. The runtime identity and the release storage permission are separate. CI/CD credentials stay outside the package.

Platform revisions and the Discussion Studio release pointer have separate lifecycles. Restoring an older platform revision requires checking database migration compatibility.
