# Lime Street Platform
Enterprise AI-assisted application development and execution. Separate installations per firm; portable infrastructure; independent apps and embedded experiences.

## Local development
Prerequisites: Node.js 22, npm, Docker (optional for PostgreSQL).
Run `npm install`, then `npm run dev:api` and `npm run dev:hub` in separate terminals. Hub: http://localhost:4200; API: http://localhost:3000/api/v1/health.
Run `npm test` and `npm run build`. Generate and commit a reviewed lockfile before production use.

This initial slice is local-only, in-memory and unauthenticated. Do not expose it to a network. PostgreSQL, OIDC and deployment are planned, not implemented.
See ARCHITECTURE.md, BUILD_PLAN.md, AGENTS.md.
