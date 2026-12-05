# Build plan

Sprint 1 has locked dependencies, passing Angular and NestJS builds on Node.js 22, a revised Hub, and a PostgreSQL-backed local registry.

| ID | Work package | Acceptance | Status |
|---|---|---|---|
| LS-001 | Monorepo | Hub and API build independently | Verified on Node.js 22 |
| LS-002 | Local environment | Compose PostgreSQL and documented commands | Verified locally with Docker Compose and PostgreSQL 17 |
| LS-003 | Manifest | Versioned schema and example, automated validation | Verified by automated v1alpha1 schema validation of the example |
| LS-004 | Registry | PostgreSQL migrations and durable records | Verified on PostgreSQL 17, including persistence across API restarts |
| LS-005 | Identity | OIDC and deny-by-default permissions | Azure staging sign-in confirmed by the user. Reader and ungranted role checks pending |
| LS-006 | Catalogue | Hub reads API and lists apps | Verified through the Angular development proxy |
| LS-007 | Creation | Validated form and registration | API validation, registration and duplicate handling verified |
| LS-008 | Reference SPA | Independently hosted static experience | Standalone artifact, local preview and separate Azure origin verified |
| LS-009 | Embedded viewer | Isolated origins and verified messaging | Planned |
| LS-010 | CI | Locked dependency install, builds, tests, scan | GitHub CI, staging package, high-severity audit and live Azure CD are verified. The dedicated GitHub workload identity deployed revision `limestreet-staging--c0a13c3eb6561-r46765969272-1` and it passed OIDC health and anonymous release checks |
| LS-011 | GitHub provisioning | Scoped GitHub App creates repo from template | Verified with the scoped GitHub App in limestreet-platform. The private rehearsal repository built offline and was registered in the local catalogue |
| LS-012 | Deployment | Build immutable artifact, preview, promote, rollback | Live Azure storage status, digest verification, signed Hub promotion and rollback are verified. The staging Hub uses managed-identity storage access and Blob versioning. The live pointer is restored to `e7f2ee79` |
| LS-013 | Studio | VS Code workspace and portable agent instructions | Experience and Business workspaces verified in generated repositories |
| LS-014 | Business runtime | Backend, database, storage, roles | Live HTTPS Container App, PostgreSQL, database login and confidential OIDC client verified in staging. Live anonymous denial, Reader, Editor and ungranted role behavior are verified |
| LS-015 | Connect | Scoped credentials and connector contracts | Local typed GitHub and Azure Storage contracts verified. Secret references and scoped grants are stored in PostgreSQL; Publisher-only management and Reader listing are enforced |
| LS-016 | Execution | Queue, isolated workers and audit | PostgreSQL queue and lease lifecycle, typed reference-release verification tasks, worker completion contract and immutable audit events are verified locally and live in revision `limestreet-staging--c1e1ba7403fce-r46768190277-1` |
| LS-017 | Local agent | Enrolment, signed jobs, consent, revocation | PostgreSQL device, consent and audit records, one-time credentials, Ed25519-signed jobs, explicit consent and revocation are live in revision `limestreet-staging--c785a454b59fe-r46769572705-1` |
| LS-018 | AI | Gateway, evaluations, model budgets | Provider-neutral governed gateway, model allowlist, per-application budgets, tool-policy grants and persistent evaluation records are live in revision `limestreet-staging--c7e56b3ebd4e5-r46770490695-1` |
| LS-019 | Marketplace | Approved versioned skills and templates | Immutable artifact metadata, approval/revocation lifecycle, per-application grants and install audit are live in revision `limestreet-staging--c1134e40a8e90-r46772097688-1` |
| LS-020 | External access | Guest scope, expiry and separate gateway | Scoped one-time invitations, 24-hour default expiry, bearer guest sessions, redemption, revocation and access audit are live in revision `limestreet-staging--c1f0aefe4a122-r46773071414-1` |
| LS-021 | Access management | Publishers manage Entra app roles from the Hub with audit | Allowlisted Graph assignment, guest invitation, self-removal guard and audit verified by unit tests; Hub page verified in desktop and mobile Playwright. Azure identity and Graph permissions not yet configured in staging |

The Hub **Testing** view shows recorded Sprint 1 cases in five columns in a single horizontal row. Desktop checks cover status filters, case details and evidence in a dialog, sidebar controls, and the public landing and signed-in workspace. See the [Sprint 1 execution notes](docs/TESTING_DASHBOARD.md) for verification by objective.

## Sprint 1 local execution plan

| Order | Work and acceptance | Evidence |
|---|---|---|
| 1 | Start PostgreSQL, apply migrations, seed Discussion Studio, and run the Angular Hub and Control API on loopback. Operations should show the API responding, the registry healthy, and local runtime metadata. | Hub Operations and local setup commands |
| 2 | Build on Node.js 22 and run the unit and PostgreSQL integration suites. Exercise registration, duplicate handling, OIDC grants, and the degraded and recovered registry states. | Hub Testing and the execution notes |
| 3 | Build the standalone Discussion Studio artifact. Serve it on a separate loopback origin and verify the digest, promotion and rollback fixture, and live pointer history. | Verified locally in Chrome and with the publisher integration fixture. See the [execution notes](docs/TESTING_DASHBOARD.md#local-discussion-studio-release-rehearsal--1-december-2026). |
| 4 | Package the platform and validate the archive and its build metadata. Confirm Operations distinguishes the packaged artifact, the API process start and any recorded deployment timestamp. | Verified on clean commit `aea9d20` through loopback HTTPS and a packaged restart. See the [packaged rehearsal](docs/TESTING_DASHBOARD.md#packaged-platform-rehearsal--1-december-2026). |
| 5 | Define the repository template inputs and manifest output. Use a local fixture before connecting a scoped GitHub App. | Verified with the [local provisioning contract](docs/adr/0007-local-repository-provisioning.md), automated tests, and the Team Notes browser check. |

The executive view in **Plan & progress** summarizes the milestone outcomes, steps, acceptance criteria and shared rollout gates. Local work can proceed while staging verification is on hold.

## Next Business runtime step (LS-014)

The standalone Business package passed the local HTTPS rehearsal with PostgreSQL migrations, secure cookies and anonymous, ungranted, Reader and Editor checks. Azure preflight created the Business database and Entra registration and published the ingress-ready image to the private registry. The Business-only PostgreSQL login is verified in Azure, and the separate Container App is deployed and healthy at `https://limestreet-business-notes.bluecliff-2c6413b1.ukwest.azurecontainerapps.io/`. Live `/api/health` is 200, anonymous `/api/notes` is 401, and Reader, Editor and ungranted role behavior are all verified live for the staging identity; Tarun Dhilon has both `business_reader` and `business_editor` staging roles. See the [Business HTTPS rehearsal](docs/TESTING_DASHBOARD.md#business-https-package-rehearsal--1-december-2026).

## Release gates

- For shared access, complete live Entra reader and ungranted role checks. Retain the results with the HTTPS sign-in evidence.
- For live Hub publishing, the staging runtime grant is configured and live CLI promotion and rollback are verified. Complete the interactive signed-in Publisher check in the Hub before treating the final UI control as pass.
- For Azure pipeline deployment, configure the scoped federated identity and verify the running revision and health against the tested artifact.

## Release sequence
v0.1: local registry, tested builds and persistence. Verify OIDC and authorization against the target identity provider and HTTPS proxy before allowing shared access.
v0.2: GitHub-to-static-SPA publishing, preview and rollback.
v0.3: Studio and full-stack application templates.
v0.4: connectors and data services.
v0.5: controlled distributed execution.
v0.6: AI gateway, external collaboration and pilot assurance.
No committed dates until capacity and dependency constraints are known.
