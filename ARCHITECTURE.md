# Target architecture — v0.1

## Product direction
Lime Street Hub (Angular), Studio (VS Code and agent skills), Runtime (web/server workers), Connect (connectors), Agent (local device), Control (NestJS control plane). Each firm installs its own stack and owns its applications, source, secrets and data. No central telemetry dependency. GitHub is source control; provider interfaces isolate hosting and identity.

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
Angular Hub and NestJS API, in-memory registry, local-only binding, sample manifest and schema, independent static reference SPA. No authentication, persistence, provisioning, or actual deployment yet. Do not use with real data.

## Future components
GitHub App provisioning, immutable release/deployment registry, storage, connector SDK, execution broker, local agent, isolated Node/Python/Playwright workers, AI gateway, marketplace, external access.

## Ownership
Clean-room implementation. Do not import employer/client IP or confidential information without documented rights.
