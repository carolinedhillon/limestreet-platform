# Target architecture — v0.1

## Product direction
Limestreet Hub (Angular), Studio (VS Code and agent skills), Runtime (web/server workers), Connect (connectors), Agent (local device), Control (NestJS control plane). Each firm installs its own stack and owns its applications, source, secrets and data. No central telemetry dependency. GitHub is source control; provider interfaces isolate hosting and identity.

## Application profiles
- Experience: independently built static SPA or embedded experience.
- Business: adds backend, database, roles and workflows.
- Intelligent: adds approved AI, server scripts, local execution and orchestration.
Profiles are defaults, not permission grants. All capabilities require centrally enforced grants.

## Boundaries
Hub -> control API -> registry and deployment adapters. Application code never accesses control-plane database. Per-app origins and identities; sandboxed cross-origin iframe with validated postMessage contract. External guests have scoped access through separate gateway. OIDC, workload identity, network isolation, signed artifacts, ephemeral builds and audit are required before pilot. No secrets in browser code.
Execution broker accepts versioned task IDs and typed inputs only; local devices use outbound authenticated connection, signed tasks, scoped filesystem access, consent, cancellation and kill switch. No arbitrary remote shell. Development and business execution are separate trust domains.
AI coding agents use repository instructions; runtime AI uses a governed gateway with model and tool policy, budget, approved data handling and reviewed feedback.

## Portability
OCI containers, Kubernetes/Helm for production, Docker Compose locally, PostgreSQL, object-storage adapters, OpenAPI/OIDC. Managed service adapters optional. Validate each target environment. No direct cloud vendor dependency in application code.
 
## Current slice
Open **Architecture** in the Hub workspace sidebar to see the platform request path and the independent app release path.

The Angular Hub lists and registers applications through the NestJS Control API. The local Angular development server proxies the same-origin `/api/v1` requests to the loopback API. The API owns the PostgreSQL registry and validates catalogue records before writing them. PostgreSQL enforces unique IDs, and the API returns HTTP 409 for an existing ID.

Apply versioned SQL migrations before starting the API. The optional seed command adds the Discussion Studio catalogue record. The static reference SPA and its sample manifest can be hosted independently. CI validates the sample against the v1alpha1 JSON Schema. Registration records catalogue metadata only. The reference experience builds as a standalone artifact with source and content digests. The reference release adapter supports separate-origin Azure previews, promotion and one-step rollback. The Hub exposes publisher-only release controls and reads the reference app history from versioned pointer storage. A local provisioning command generates a standalone Experience repository with a validated manifest and independent build. An operator-side GitHub App adapter is verified against a local fixture for private template creation, app initialization, and restart-safe catalogue registration. The live test installation created one private repository from the Experience template and registered it locally. Actor-attributed audit and shared provisioning remain future work. See [ADR 0008](docs/adr/0008-github-app-provisioning.md). See [ADR 0007](docs/adr/0007-local-repository-provisioning.md). See [ADR 0004](docs/adr/0004-static-release-artifact.md). See [ADR 0002](docs/adr/0002-postgresql-application-registry.md).

The Control API handles OIDC sign-in as a confidential client and stores Hub sessions in PostgreSQL. A global guard enforces explicit catalogue permissions. Development mode is an explicit, local-only configuration. Shared access requires testing against the target identity provider and HTTPS proxy, and pilot requirements include audit and isolation. See [ADR 0003](docs/adr/0003-oidc-hub-sessions.md).

The public landing page does not call the session API. In the Hub workspace, all pages require a valid session with catalogue read access. The Operations cockpit uses the independently available public API liveness endpoint after the workspace access check. The access-controlled operations endpoint probes the registry and reference release pointer and reports deployment provenance. See [ADR 0006](docs/adr/0006-platform-operations.md).

New standalone Experience repositories include a relative VS Code workspace, offline install and build tasks, and shared coding-agent instructions. The GitHub adapter adds missing Studio files to newly provisioned repositories while preserving project-specific files. See [ADR 0009](docs/adr/0009-studio-experience-workspace.md).

The local Business template has its own Node.js HTTP process, PostgreSQL database and schema migration. It serves a same-origin UI and API on loopback. The app supports local OIDC sign-in and enforces Reader and Editor grants in its own API. The generated Business app packages built assets, its runtime and migrations for an independent HTTPS origin. The local HTTPS rehearsal verified app roles and persistence with an OIDC fixture. Live staging-provider verification and production storage remain open. See [ADR 0010](docs/adr/0010-business-app-template.md).

## Future components
Shared GitHub App provisioning, immutable release/deployment registry, storage, connector SDK, execution broker, local agent, isolated Node/Python/Playwright workers, AI gateway, marketplace, external access.

## Ownership
Clean-room implementation. Do not import employer/client IP or confidential information without documented rights.
