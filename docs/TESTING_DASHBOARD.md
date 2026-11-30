# Sprint 1 testing dashboard

**Baseline** · 30 November 2026 · `sprint-1/foundation` · `a8912e9`

**CI passed** · 4/4 unit and foundation tests · 1/1 PostgreSQL integration test · Chrome smoke checks passed. [GitHub Actions evidence](https://github.com/limestreet-platform/platform/actions/runs/46515786613)

| Objective | What shipped | Test result |
|---|---|---|
| 1. Build validation | Independent Angular Hub and NestJS Control API workspaces | **Pass** · Both built on Node.js 22 locally and in CI. |
| 2. Compilation and dependencies | Supported Node.js 22 setup and Angular development configuration | **Pass** · Clean Node.js 22 install and compilation. The initial Angular build stalled under Node.js 23. |
| 3. Dependency lockfile | Root npm workspace lockfile and locked CI install | **Pass** · `npm ci` succeeded locally and in CI. |
| 4. Frontend and backend integration | Hub proxies catalogue requests to the Control API | **Pass** · Proxy smoke checks and Chrome verified listing, registration, persistence on reload, and duplicate feedback. |
| 5. Enterprise Hub design | White catalogue, dark green navigation, responsive layout, and form feedback | **Pass · browser smoke** · Desktop and 375 px mobile checks passed, including no horizontal overflow at 375 px. |
| 6. PostgreSQL registry | Durable catalogue records and database-enforced unique application IDs | **Pass** · PostgreSQL 17 integration test verified validation, concurrent registration yielding HTTP 201 and 409, and persistence across API restarts. |
| 7. Migrations and seed | Versioned SQL, migration tracking and locking, and Discussion Studio seed | **Pass** · Integration test verified concurrent migration runs and repeatable seeding with one sample record. |
| 8. Local development | Compose PostgreSQL, loopback bindings, environment example, and setup commands | **Partial** · Compose configuration parsed. API and Hub ran against temporary PostgreSQL 17. Local Compose startup remains unverified because the Docker daemon was unavailable. |
| 9. Automated tests | Unit and foundation checks, PostgreSQL integration test, and CI audit gate | **Pass** · 4/4 unit and foundation tests and 1/1 integration test. Audit passed the high-severity gate and reported moderate Angular CLI transitive findings. Chrome checks were run separately. |
| 10. Documentation | Build plan, architecture, setup guide, and PostgreSQL ADR | **Reviewed** · Documentation records the implemented scope and remaining release gates. |

## Remaining verification

- Start PostgreSQL through Docker Compose on a developer machine and rerun the local setup.
- Full example manifest validation, OIDC and deny-by-default authorization remain open in the [build plan](../BUILD_PLAN.md).

For subsequent Sprint 1 changes, record the verified commit, dated test evidence, and any checks still pending.
