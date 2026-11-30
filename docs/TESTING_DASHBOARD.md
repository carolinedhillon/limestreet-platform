# Sprint 1 testing dashboard

**Initial baseline** · 30 November 2026 · `sprint-1/foundation` · `a8912e9`

**Baseline CI passed** · 4/4 unit and foundation tests · 1/1 PostgreSQL integration test · Chrome smoke checks passed. [GitHub Actions evidence](https://github.com/limestreet-platform/platform/actions/runs/46515786613)

| Objective | What shipped | Test result |
|---|---|---|
| 1. Build validation | Independent Angular Hub and NestJS Control API workspaces | **Pass** · Both built on Node.js 22 locally and in CI. |
| 2. Compilation and dependencies | Supported Node.js 22 setup and Angular development configuration | **Pass** · Clean Node.js 22 install and compilation. The initial Angular build stalled under Node.js 23. |
| 3. Dependency lockfile | Root npm workspace lockfile and locked CI install | **Pass** · `npm ci` succeeded locally and in CI. |
| 4. Frontend and backend integration | Hub proxies catalogue requests to the Control API | **Pass** · Proxy smoke checks and Chrome verified listing, registration, persistence on reload, and duplicate feedback. |
| 5. Enterprise Hub design | White catalogue, dark green navigation, responsive layout, and form feedback | **Pass · browser smoke** · Desktop and 375 px mobile checks passed, including no horizontal overflow at 375 px. |
| 6. PostgreSQL registry | Durable catalogue records and database-enforced unique application IDs | **Pass** · PostgreSQL 17 integration test verified validation, concurrent registration yielding HTTP 201 and 409, and persistence across API restarts. |
| 7. Migrations and seed | Versioned SQL, migration tracking and locking, and Discussion Studio seed | **Pass** · Integration test verified concurrent migration runs and repeatable seeding with one sample record. |
| 8. Local development | Compose PostgreSQL, loopback bindings, environment example, and setup commands | **Pass** · Local Compose brought PostgreSQL 17 to healthy. Migrations, seeding and the registry integration test passed against it. |
| 9. Automated tests | Unit and foundation checks, PostgreSQL integration test, and CI audit gate | **Pass** · Latest local run passed 7/7 unit and foundation tests and 1/1 integration test. Audit passed the high-severity gate and reported moderate Angular CLI transitive findings. Chrome checks were run separately. |
| 10. Documentation | Build plan, architecture, setup guide, and PostgreSQL ADR | **Reviewed** · Documentation records the implemented scope and remaining release gates. |

## Verification follow-up · 30 November 2026

| Check | Result | Reproduce |
|---|---|---|
| Application manifest (LS-003) | Passed. Discussion Studio YAML satisfies the complete v1alpha1 schema. Negative tests cover invalid schema fields and duplicate YAML keys. | `npm test` |
| Local Compose (LS-002) | Passed. A temporary Compose project reached healthy PostgreSQL 17 and passed migrations, seeding and the registry integration test. | Follow the [local setup](../README.md#local-development) and run `npm run test:integration`. |

## Identity and access (LS-005)

| Session | List applications | Register an application |
|---|---|---|
| Anonymous | HTTP 401 | HTTP 401 |
| Signed in without a recognized role | HTTP 403 | HTTP 403 |
| Reader | HTTP 200 | HTTP 403 |
| Registrar | HTTP 200 | HTTP 201 for a valid new record |

**Automated verification** · The OIDC and registry integration suites passed against PostgreSQL 17. The OIDC fixture exercised PKCE, invalid signatures, issuer, audience, nonce, expiry and callback state, plus session rotation, cross-origin mutation rejection and sign-out.

**Chrome smoke checks** · The Hub hid the catalogue from an ungranted user, hid registration from a reader at 375 px, and let a registrar create an application. Sign-out returned all three roles to sign-in.

**Deployment verification pending** · Run the access matrix against the selected identity provider and HTTPS reverse proxy. Role changes take effect on the next sign-in or session expiry. Hub sign-out leaves provider-session lifetime to the identity provider.

For subsequent Sprint 1 changes, record the verified commit, dated test evidence, and any checks still pending.
