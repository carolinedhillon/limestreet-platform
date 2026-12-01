# Business app

This app serves a browser UI and a notes API from one local Node.js process. Its PostgreSQL database belongs to the application. Use Node.js 22.12 or later in the 22.x line.

## Run locally

1. Copy `.env.example` to `.env`. Set a local development password in `POSTGRES_PASSWORD` and set `DATABASE_URL` to `postgresql://business_app:<url-encoded-password>@127.0.0.1:55432/business_app` with that password. Keep `.env` local.
2. Run `docker compose up -d --wait postgres` to start the app database.
3. Run `npm ci --no-audit --ignore-scripts`, `npm run db:migrate`, and `npm run build`.
4. Start the app with `npm start` and open [the local app](http://127.0.0.1:4302/).

Use `POSTGRES_PORT` and `PORT` to avoid collisions with another local app. Use the chosen database port in `DATABASE_URL`. You can also point `DATABASE_URL` at a development database dedicated to this app.

Open `studio.code-workspace` in VS Code for the install, build, migration, and start tasks. Run them on demand. Start PostgreSQL before the migration task.

The local server binds to loopback and uses synthetic notes. Shared hosting requires an authenticated runtime with application roles. Browser assets are built into `dist/`, and `scripts/` holds the API and migration commands.
