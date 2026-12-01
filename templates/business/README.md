# Business app

This app serves a browser UI and a notes API from one local Node.js process. Its PostgreSQL database belongs to the application. Use Node.js 22.12 or later in the 22.x line.

## Run locally

1. Copy `.env.example` to `.env`. Set a local development password in `POSTGRES_PASSWORD` and set `DATABASE_URL` to `postgresql://business_app:<url-encoded-password>@127.0.0.1:55432/business_app` with that password. Keep `.env` local.
2. Run `docker compose up -d --wait postgres` to start the app database.
3. Run `npm ci --no-audit --ignore-scripts`, `npm run db:migrate`, and `npm run build`.
4. Start the app with `npm start` and open [the local app](http://127.0.0.1:4302/).

Use `POSTGRES_PORT` and `PORT` to avoid collisions with another local app. Use the chosen database port in `DATABASE_URL`. You can also point `DATABASE_URL` at a development database dedicated to this app.

Open `studio.code-workspace` in VS Code for the install, build, migration, and start tasks. Run them on demand. Start PostgreSQL before the migration task.

Browser assets are built into `dist/`, and `scripts/` holds the API and migration commands.

## Test sign-in and roles locally

Set `AUTH_MODE=oidc` in the local environment. Configure a confidential OIDC client with `OIDC_ISSUER`, `OIDC_CLIENT_ID`, and `OIDC_CLIENT_SECRET`. Use authorization code flow with S256 PKCE and `client_secret_basic`. Register the exact callback `http://127.0.0.1:4302/api/auth/callback`, using the configured `PORT` if it differs. A loopback issuer can use HTTP for testing.

The app reads an array from the ID token claim named by `OIDC_ROLES_CLAIM`, which defaults to `roles`. Assign `business_reader` to view notes or `business_editor` to view and create them. Accounts without either grant receive no note access. Run `npm run db:migrate` before starting the app. Existing notes stay in the same database. Sign out invalidates the app session. Role changes take effect on the next sign-in or session expiry.

Use synthetic notes in both local modes. The runtime binds to loopback. An independently hosted HTTPS runtime and staging-provider verification are follow-up work.
