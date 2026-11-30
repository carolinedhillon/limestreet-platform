# Build plan

Status: initial scaffold; builds and integration tests pending.

| ID | Work package | Acceptance | Status |
|---|---|---|---|
| LS-001 | Monorepo | Hub and API build independently | Scaffold |
| LS-002 | Local environment | Compose PostgreSQL and documented commands | Scaffold |
| LS-003 | Manifest | Versioned schema and example, automated validation | Scaffold |
| LS-004 | Registry | PostgreSQL migrations and durable records | Planned |
| LS-005 | Identity | OIDC and deny-by-default permissions | Planned |
| LS-006 | Catalogue | Hub reads API and lists apps | Scaffold |
| LS-007 | Creation | Validated form and registration | Scaffold |
| LS-008 | Reference SPA | Independently hosted static experience | Scaffold |
| LS-009 | Embedded viewer | Isolated origins and verified messaging | Planned |
| LS-010 | CI | Locked dependency install, builds, tests, scan | Planned |
| LS-011 | GitHub provisioning | Scoped GitHub App creates repo from template | Planned |
| LS-012 | Deployment | Build immutable artifact, preview, promote, rollback | Planned |
| LS-013 | Studio | VS Code workspace and portable agent skills | Planned |
| LS-014 | Business runtime | Backend, database, storage, roles | Planned |
| LS-015 | Connect | Scoped credentials and connector contracts | Planned |
| LS-016 | Execution | Queue, isolated workers and audit | Planned |
| LS-017 | Local agent | Enrolment, signed jobs, consent, revocation | Planned |
| LS-018 | AI | Gateway, evaluations, model budgets | Planned |
| LS-019 | Marketplace | Approved versioned skills and templates | Planned |
| LS-020 | External access | Guest scope, expiry and separate gateway | Planned |

## Release gates
v0.1: local registry, tested builds, OIDC and persistence before shared access.
v0.2: GitHub-to-static-SPA publishing, preview and rollback.
v0.3: Studio and full-stack application templates.
v0.4: connectors and data services.
v0.5: controlled distributed execution.
v0.6: AI gateway, external collaboration and pilot assurance.
No committed dates until capacity and dependency constraints are known.
