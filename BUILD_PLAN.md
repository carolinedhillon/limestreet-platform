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
| LS-010 | CI | Locked dependency install, builds, tests, scan | GitHub CI and staging package verified. Azure CD awaits the scoped workload identity |
| LS-011 | GitHub provisioning | Scoped GitHub App creates repo from template | Planned |
| LS-012 | Deployment | Build immutable artifact, preview, promote, rollback | Reference app preview, promotion and rollback verified live on Azure. Hub controls and history tested with a fixture. Live adapter access pending |
| LS-013 | Studio | VS Code workspace and portable agent skills | Planned |
| LS-014 | Business runtime | Backend, database, storage, roles | Planned |
| LS-015 | Connect | Scoped credentials and connector contracts | Planned |
| LS-016 | Execution | Queue, isolated workers and audit | Planned |
| LS-017 | Local agent | Enrolment, signed jobs, consent, revocation | Planned |
| LS-018 | AI | Gateway, evaluations, model budgets | Planned |
| LS-019 | Marketplace | Approved versioned skills and templates | Planned |
| LS-020 | External access | Guest scope, expiry and separate gateway | Planned |

The Hub **Testing** view shows recorded Sprint 1 case outcomes, environments and evidence. See the [Sprint 1 execution notes](docs/TESTING_DASHBOARD.md) for verification by objective.

## Release gates
v0.1: local registry, tested builds and persistence. Verify OIDC and authorization against the target identity provider and HTTPS proxy before allowing shared access.
v0.2: GitHub-to-static-SPA publishing, preview and rollback.
v0.3: Studio and full-stack application templates.
v0.4: connectors and data services.
v0.5: controlled distributed execution.
v0.6: AI gateway, external collaboration and pilot assurance.
No committed dates until capacity and dependency constraints are known.
