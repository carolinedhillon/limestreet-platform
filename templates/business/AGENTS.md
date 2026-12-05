# Coding agent instructions

- Read [README.md](README.md) and [limestreet.yaml](limestreet.yaml) before making changes.
- Keep browser code in `src/`, data access in the server, and schema changes in `migrations/`. Build into `dist/` and keep the app independent of the Limestreet API and database.
- Work with the app's own loopback PostgreSQL database and synthetic notes. Keep secrets, employer-owned code, and client data out of the repository.
- Request approval before changing the app ID, backend setting, requested capabilities, or hosting boundary.
- Verify changes on Node.js 22 with `npm ci --no-audit --ignore-scripts`, `npm run build`, and a local migration and API check when database behavior changes.
- Open `studio.code-workspace` in VS Code and run its tasks on demand.
- For setup, local runs, GitHub and Azure staging, use the `limestreet-app` skill. Install it with `npx skills add limestreet-platform/platform --skill limestreet-app`. Ask before pushing, creating cloud resources or deploying.
