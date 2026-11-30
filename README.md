# Lime Street Platform

Enterprise AI-assisted application development and execution. Each firm runs its own installation. Applications build and deploy independently of the platform.

## Local development

Use Node.js 22.12 or later in the 22.x line, npm, and Docker with Compose v2. You can also supply an existing PostgreSQL instance.

```sh
npm ci
cp .env.example .env
```

Set `POSTGRES_PASSWORD` in the ignored `.env` file to a password for your local Compose database. Then run:

```sh
docker compose up -d --wait postgres
npm run db:migrate
npm run db:seed
```

Run `npm run dev:api` and `npm run dev:hub` in separate terminals. The [Hub](http://127.0.0.1:4200) proxies `/api/**` to the [Control API](http://127.0.0.1:3000/api/v1/health). Both bind to loopback. The seed command adds Discussion Studio and can be rerun safely. Registered applications persist in the database across API restarts; `docker compose down` keeps the database volume.

To use an existing PostgreSQL server, configure `DATABASE_URL` or the standard `PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE` and `PGPASSWORD` variables in your shell or `.env`, then run the migration and optional seed commands. The local catalogue is unauthenticated and intended for development data only.

## Verification

- `npm run build` builds both workspaces. Run `npm run build -w @limestreet/hub` or `npm run build -w @limestreet/control-api` to build either independently.
- `npm test` runs the foundation and registration validation tests without PostgreSQL, including validation of the Discussion Studio YAML manifest against the v1alpha1 JSON Schema.
- `npm run test:integration` uses the configured PostgreSQL server and creates and removes an isolated schema. Use a disposable development database and a role with schema creation permissions.
- `npm audit --audit-level=high` checks the locked dependency tree.

See [architecture](ARCHITECTURE.md), [build plan](BUILD_PLAN.md), and [coding agent instructions](AGENTS.md).
