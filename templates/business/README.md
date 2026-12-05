# Limestreet application

This application serves a browser UI and a notes API from one Node.js process. Its PostgreSQL database belongs to the application. Use Node.js 22.12 or later in the 22.x line. The application is registered in the Limestreet catalogue, which has its setup guide at `/catalogue/<app-id>/setup`.

## Work with a coding agent

Install the Limestreet skill in this repository so Copilot, Claude Code or Codex knows how to run, push and deploy the application:

```sh
npx skills add limestreet-platform/platform --skill limestreet-app
```

It needs read access to the private platform repository. Run `npx skills update` to pick up changes. Your agent also reads [AGENTS.md](AGENTS.md) for this repository's rules.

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

Use synthetic notes in both local modes. HTTP binds to loopback.

## Package and run over HTTPS

From the app repository, run `npm run package`. It builds the browser assets and writes a fresh runtime package to `dist/release`. To use another location, pass a new directory whose parent exists with `npm run package -- /path/to/new-release`. The release contains built assets, migrations, runtime scripts and the dependency lockfile. Keep environment files, credentials, certificates and database data outside the release.

Install the locked dependencies inside the release directory with `npm ci --omit=dev --ignore-scripts`. Set the runtime environment for your own app:

| Setting | Purpose |
|---|---|
| `NODE_ENV=production`, `AUTH_MODE=oidc` | Enable the HTTPS runtime with sign-in and app roles. |
| `APP_ORIGIN=https://business.example` | Use the app's dedicated HTTPS hostname. Include a port if users connect on a non-default port. |
| `PORT`, `BIND_ADDRESS` | The listener defaults to `127.0.0.1:4302`. Set an explicit bind address only when the app is ready for network traffic. |
| `TLS_MODE` | Defaults to `direct`. Set `ingress` behind a trusted proxy that terminates HTTPS, preserves the app host, and overwrites `X-Forwarded-Proto`. |
| `TLS_CERT_FILE`, `TLS_KEY_FILE` | Paths to the TLS certificate chain and private key in direct mode. Omit both in ingress mode. |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | Use an HTTPS issuer and a dedicated confidential client. Register the exact `APP_ORIGIN` plus `/api/auth/callback`. |
| `OIDC_ROLES_CLAIM` | Defaults to `roles`. The staging provider must issue the app-specific Reader and Editor role values. |
| `DATABASE_URL` | Use PostgreSQL dedicated to this app. Require certificate verification when connecting to a remote database. |

Run `npm run db:migrate` and then `npm start`. Check `/api/health` over HTTPS and prove anonymous and ungranted denial, Reader read-only access, Editor writes, and sign-out with staging accounts. With ingress mode, keep the plaintext listener reachable only through the trusted ingress. With direct mode, route through an HTTPS listener or TCP passthrough. Keep application names on separate hostnames.

## Deploy to Azure staging

`.github/workflows/deploy.yml` builds the app on every push and pull request. On pushes to `main`, it also packages the runtime, builds the `Dockerfile` image, pushes it to the platform registry, rolls out a new Container App revision and checks `/api/health`. The deploy job stays off until the repository variable `AZURE_CLIENT_ID` is set.

The platform command `npm run app:azure -- <app-id> "<app name>" --repo <owner>/<repo>` creates the staging resources and sets these repository variables: `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `AZURE_RESOURCE_GROUP`, `AZURE_REGISTRY`, `AZURE_CONTAINER_APP` and `APP_ORIGIN`. GitHub signs in to Azure with OIDC; the repository stores no Azure secrets. The app is served at `https://<app-id>.<domain>`.
