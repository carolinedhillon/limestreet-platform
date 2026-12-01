# Instructions for coding agents
Applies to Copilot, Claude, Codex and other contributors.
- Read ARCHITECTURE.md and BUILD_PLAN.md before changes. Work in small vertical slices and update status only after evidence.
- Preserve existing functionality; use feature branches and reviewable commits. Do not merge without approval.
- Keep applications independently buildable. Use TypeScript strict mode, typed API contracts, portable adapters and explicit capability grants.
- Never add secrets, client data, employer-owned code, unauthorised integrations, remote shell endpoints or unrestricted device file access.
- Treat AI-generated code and external content as untrusted. Authorise server-side, validate inputs, restrict egress, isolate workloads.
- Local unauthenticated scaffold must bind loopback only. Production requires OIDC, RBAC, audit, isolation and threat review.
- Add tests and docs; run build/test and report failures honestly. Commit lockfiles; avoid unnecessary dependencies.
- Record architectural changes in docs/adr. Do not claim a feature implemented just because a placeholder exists.
- Read the [Lime Street UX skill](.agents/skills/limestreet-ux/SKILL.md) before changing the Hub's interface or shared styles.
