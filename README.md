# Limestreet Platform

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

On macOS, run `./start.sh` from the platform directory to start the Control API and Hub in separate Terminal windows. Make sure new Terminal windows use the Node.js version required by `package.json`. Press Ctrl+C in either window to stop its server. To launch manually, run `npm run dev:api` and `npm run dev:hub` in separate terminals.

The [landing page](http://127.0.0.1:4200) links to the [Hub catalogue](http://127.0.0.1:4200/catalogue), which proxies `/api/**` to the [Control API](http://127.0.0.1:3000/api/v1/health). Both bind to loopback. The seed command adds Discussion Studio and can be rerun safely. Registered applications persist in the database across API restarts; `docker compose down` keeps the database volume.

To use an existing PostgreSQL server, configure `DATABASE_URL` or the standard `PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE` and `PGPASSWORD` variables in your shell or `.env`, then run the migration and optional seed commands. The example environment selects unauthenticated loopback development mode. Use it with development data and keep both listeners on loopback.

With `AUTH_MODE=local` in `.env`, open the catalogue directly. The Control API grants the local development session automatically. Signing out marks that browser session signed out; signing in restores access. Local sessions are in memory and reset on API restart, and do not provide production security. If the Hub says it could not check your access, check that PostgreSQL is running and that the Control API started successfully. Open the [local session endpoint](http://127.0.0.1:4200/api/v1/auth/session) through the Hub to check its status.

Apps can request a return to a same-origin path using `/api/v1/auth/login?returnTo=<encoded-path>`. External URLs and API paths are rejected. For OIDC, each app origin must be configured as a permitted Hub origin and proxy the API on that same origin.

The public landing page is available without a session. In OIDC mode, the **Sign in to workspace** link opens the sign-in screen for anonymous visitors. Workspace pages require the catalogue read grant. The top bar shows the account name when the identity provider supplies it. Loopback mode shows **Local development**.

### Share the deployed catalogue

Local and deployed Hubs use one catalogue, so registered applications are the same everywhere. The deployed Control API owns the registry. A local Control API forwards catalogue reads and registrations to it.

1. Generate a token with `openssl rand -hex 32`. On the deployed Control API, set it as the `CATALOGUE_API_TOKEN` secret. It must be at least 32 characters. It grants only catalogue reads, registrations and deletions at `/api/v1/apps`.
2. In your local `.env`, set `CATALOGUE_UPSTREAM` to the deployed Hub origin, for example `https://ls.tarundhillon.com`, and `CATALOGUE_UPSTREAM_TOKEN` to the same token. Restart the API.

The local catalogue then lists the deployed applications, and registrations go to the deployed registry. Operations reports the registry as unavailable when the shared catalogue cannot be reached. Keep the token in `.env` and the deployment secret store only. To switch back to the local PostgreSQL registry, comment out both lines and restart the API. See [ADR 0019](docs/adr/0019-shared-catalogue.md).

### Local dashboards

- [Plan & progress](http://127.0.0.1:4200/?view=progress) shows the executive summary, open release gates, next steps, and milestone acceptance criteria.
- [Operations](http://127.0.0.1:4200/?view=operations) runs checks when the view opens and on **Refresh checks**. An already open Operations view can report API downtime. Opening the view requires a successful workspace access check. Registry status checks that the catalogue relation can be queried. Release storage is disabled in local mode.
- Use the button at the bottom edge of the desktop sidebar to switch the workspace sidebar between full labels and a slim icon rail. [Testing](http://127.0.0.1:4200/?view=testing), [Releases](http://127.0.0.1:4200/?view=releases), and [Architecture](http://127.0.0.1:4200/?view=architecture) are in the sidebar. Testing lays its five groups out in a single horizontal row that scrolls when needed. Architecture shows the platform request path and the independent app release path. The top search bar finds workspace pages or opens the catalogue with a matching name or ID filter.

Operations shows the local API checkout commit captured at startup, working tree status, and the process start time. The local checkout is a development run. Release archives include a build timestamp and source commit when available. To surface deployment metadata for a packaged release, supply `LIMESTREET_REVISION` and `LIMESTREET_DEPLOYED_AT` at deployment time. Use a UTC ISO timestamp, for example `2026-12-01T09:00:00Z`. The cockpit reports unrecorded fields and keeps the runtime start time separate.

## Google Drive

In local development, open **Drive** from the sidebar to choose a service account JSON key and enter the base folder link or ID. **Test connection** verifies the key, checks that the folder exists and is readable, and asks Google to list its contents. **Save connection** applies the tested settings until the Control API restarts. The startup defaults come from `GOOGLE_DRIVE_LIST_FOLDER_ID` and `GOOGLE_DRIVE_KEY_FILE` in the ignored `.env` file.

### Publish articles from Drive

The Hub lists public articles at `/articles`. Each Drive article is rendered from its current Google Drive YAML at `/articles/<slug>`. Signed-in users with `catalogue:register` manage articles in the Article builder at `/studio`, and preview each one at `/studio/articles/<slug>`. The public list and pages have no management controls. Configure `GOOGLE_DRIVE_ARTICLES` as a JSON array of entries with a unique lowercase hyphenated `slug`, an index `title`, and a Google Drive `fileId`. Share each file with the configured service account and restart the Control API after changing the catalogue. Edits to the source YAML appear on reload.

Users with the `catalogue:register` permission can manage articles from `/articles`. **New article** creates a YAML file in the Drive folder set by `GOOGLE_DRIVE_LIST_FOLDER_ID`, or by `GOOGLE_DRIVE_ARTICLES_FOLDER_ID` when that is set. **Edit** opens that file in Google Drive. **Delete** moves the file to the Drive trash. The service account key in `GOOGLE_DRIVE_KEY_FILE` must have **Editor** access to that folder. Writing needs the full `drive` scope. Service accounts cannot create files in a My Drive folder (Google returns "Service Accounts do not have storage quota"), so put the articles folder in a **Shared Drive** and share it with the service account. `/operations` has a **Test Drive connection** check (for users with `catalogue:register`) that reads the folder and reports edit rights and whether it is in a Shared Drive, without creating or changing files. The catalogue is still `GOOGLE_DRIVE_ARTICLES`, so add the entry shown after a create, or remove it after a delete, and restart the Control API for the change to appear. The old `GOOGLE_DRIVE_ARTICLE_FILE_ID` setting remains supported for the month-end close article when the catalogue is absent.
The public `/landing` page includes a built-in overview of services, clients and team. In local development, set `LOCAL_OFFERINGS_CLIENTS` in the ignored `.env` file to a JSON object mapping organisations to their contacts and restart the API. Shared deployments omit this local directory. To manage the whole page in Drive, register a YAML file under the `offerings` slug. It takes precedence over the built-in overview. A section-based article uses this format:

```yaml
title: Our services
subtitle: How we help finance teams.
sections:
  - id: services
    heading: Services
    body: Our work covers planning and delivery.
    entries:
      - label: Strategy
        text: Compare options and build a business case.
```

For a layout like **Key offerings**, **Clients**, **Team** or **Alliances**, set the section’s `layout` to `columns`. Desktop sections default to four columns. Set `columns` to an integer from one to five to choose a different count. Each entry uses `label` for its title, `text` for its description and `icon` for a Material Icons Outlined name. Use an optional `differentiators` list for bullet points. Existing entries with a single `differentiator` string display it as one bullet.

The client logo row is public and its company names and Drive file associations are stored in PostgreSQL. Apply migrations with `npm run db:migrate`. Set `GOOGLE_DRIVE_LOGOS_FOLDER_ID` to the destination folder ID and share that folder with the configured service account as Viewer so the API can serve the images without making the Drive folder public. Administrators with `connector:manage` can use **Manage logos** on the offerings page to add a company, upload a PNG, JPEG or WebP (up to 2 MB), or find and select a candidate from an HTTPS company website. Only use logos you have permission to publish. The website search may not find images on sites that load them dynamically, use SVG, or block automated requests; upload an image instead.

Uploads to an existing My Drive folder use a separate Google OAuth connection. Enable the Google Drive API and create an OAuth **Web application** client. Register `<Hub origin>/api/v1/client-logos/callback` as an authorized redirect URI (for example, `http://127.0.0.1:4200/api/v1/client-logos/callback` for that local Hub address). If the consent app is in testing, add the Google account as a test user. Download the client JSON to `keys/client_secret.apps.googleusercontent.com.json` (ignored by Git), or point `GOOGLE_DRIVE_LOGOS_CLIENT_FILE` at it. Alternatively, configure `GOOGLE_DRIVE_LOGOS_CLIENT_ID` and `GOOGLE_DRIVE_LOGOS_CLIENT_SECRET` on the API server; these take precedence. Restart the API after changing either. In the logo manager, select **Sign in with Google** and use an account that can edit the folder. Google requests full Drive access for this connection; tokens are kept in memory and must be reconnected after the API restarts. Replacing a logo creates a new file in the folder; the old file is not deleted. A Drive-hosted offerings article needs a section with `id: clients` for the logo row to appear.

The built-in offerings page can also display a local research note. Set `LOCAL_OFFERINGS_RESEARCH` in the ignored `.env` file to a JSON object with `heading`, `body`, a `bullets` array of strings and a `sources` array of objects with a `label` and an HTTPS `url`. Restart the local API after changing the note. Shared deployments omit it.

### Connect with Google OAuth

1. In Google Cloud, enable the Google Drive API and create a Google OAuth client of type **Web application**. If the consent app is in testing, add your Google account as a test user.
2. Open **Drive** in the Hub sidebar and copy the displayed redirect URI into the OAuth client's authorized redirect URIs. For example, use `http://localhost:4200/api/v1/drive/callback` when opening the Hub on localhost.
3. Enter the client ID and client secret in Drive, select **Connect Google Drive**, then approve read-only metadata access with Google.

Drive lists files visible to the authorized account, with links when Google supplies them. The API keeps credentials in memory for the browser connection, which lasts up to eight hours and ends when the API restarts. The same-origin routes under `/api/v1/drive` expose connection status, connect, callback, list and disconnect operations to authorized Hub clients. Disconnect clears the local connection. To revoke consent with Google, use your Google Account settings.

See [Google's OAuth web application setup](https://developers.google.com/identity/protocols/oauth2/web-server) and the [Drive connection ADR](docs/adr/0018-google-drive.md).

### Upload a local file with a service account

Run `npm ci` from the platform directory to install the official `@googleapis/drive` SDK. Set `GOOGLE_DRIVE_KEY_FILE` to the path of your downloaded service account key, or use the default `key.json` in the platform directory. Give the service account permission to add files in the destination Google Workspace Shared Drive.

```sh
GOOGLE_DRIVE_KEY_FILE="/path/to/key.json" npm run drive:upload -- "/path/to/file.pdf" SHARED_DRIVE_FOLDER_ID
```

Pass the destination folder ID directly, or configure `GOOGLE_DRIVE_UPLOAD_FOLDER_ID` in the shell. The upload prints the new file's ID and metadata. A folder shared from an individual's My Drive does not provide the pooled storage needed by a service account. See [Google's Shared Drives overview](https://developers.google.com/workspace/drive/api/guides/about-shareddrives).

## Add a Hub page

A page lives inside the Hub and ships with it. It has no repository or deployment of its own. See [ADR 0021](docs/adr/0021-pages-and-applications.md) for when to build an application instead.

1. Create `apps/hub/src/pages/<path>/` with a standalone component. Import shared Hub code from `apps/hub/src/`, never from another page folder.
2. Add an entry to `pages` in [apps/hub/src/pages/registry.ts](apps/hub/src/pages/registry.ts) with a `load` function that imports the component. The entry sets the top-level URL `/<path>`, the sidebar link and the search keywords. Add `subpages` for deeper URLs; a `:name` segment binds to the component input of the same name. Pages render inside the signed-in workspace unless marked `public`. Use `<ls-page-heading>` for the page title and `SessionStore` for permissions.
3. Run `npm test`. It checks that page paths are unique, avoid reserved URLs, and that pages do not import each other.

The router loads each page in its own bundle. Pages that call the Control API get the same session permissions as the rest of the Hub. Older `/?view=<page>` links redirect to `/<page>`.

## Set up a registered application

Each catalogue entry has a **Set up** page at `/catalogue/<app-id>/setup`. It opens with **Set up with your agent**: run `npx skills add limestreet-platform/platform --skill limestreet-app` to install the `limestreet-app` agent skill, then copy a prompt with the entry's ID, type and repository for Copilot, Claude Code or Codex. The skill covers both pages and applications. The skill lives in [skills/limestreet-app](skills/limestreet-app/SKILL.md). Installing it needs read access to this repository through Git, the GitHub CLI or SSH; edits reach users when they run `npx skills update`. The manual guide follows. For an application, **Before you start** checks the tools, **Local development** creates or clones the app repository, opens it in Studio, runs it and pushes it to GitHub, and **Azure staging** adds the staging settings, previews and applies `npm run app:azure`, adds the DNS records and runs the first deployment. For a page, the guide starts a `page/<id>` branch, scaffolds the route with `scripts/setup-page.mjs`, runs the Control API and Hub locally, checks the build and opens a pull request, because pushes to `main` deploy the Hub. Each command has a copy button. The same page is served by local and deployed Hubs.

The page's first command runs the setup script from the platform checkout:

```sh
node scripts/setup-app.mjs --backend programme-portal "Programme Cockpit"
```

The script creates the app repository next to the platform checkout, for example `../programme-portal`. Use `--dir` to choose another parent directory. For apps with a backend (`--backend`), it writes `.env` with a generated local database password and per-app ports. Then it starts the app's PostgreSQL container, installs dependencies, applies migrations and builds the app. Apps without a backend are installed and built. The script reuses an existing repository whose `limestreet.yaml` matches the ID and backend setting, so you can rerun it or run it after cloning. It prints the local address when it finishes.

## Provision a local app repository

From the platform checkout, run the following commands on Node.js 22 after installing the platform dependencies.

```sh
node scripts/provision-app.mjs team-notes "Team Notes"
cd dist/provisioned/team-notes
npm ci --offline
npm run build
python3 -m http.server 4301 --bind 127.0.0.1 --directory dist
```

The optional third argument selects a different parent directory. The generator uses the application ID as the repository directory name and requires a new directory. It creates a Git repository on `main` with a validated `limestreet.yaml`, a lockfile, and a dependency-free static site template. Serve only the generated `dist/` directory.

Apps have no backend by default. Both templates generate standalone manifests with no requested capabilities. The GitHub App command provisions apps without a backend. See [ADR 0007](docs/adr/0007-local-repository-provisioning.md).

### Generate an app with a backend

Run `node scripts/provision-app.mjs --backend business-notes "Business Notes"` to create the full-stack starter. The generated repository contains a browser UI, Node.js API, PostgreSQL Compose service, initial migration, npm lockfile, and Studio tasks. Its README describes how to configure the local database, build, and start the app. The template uses its own database and a loopback runtime, with optional OIDC and app-specific Reader and Editor roles. Its README documents the test-provider configuration. Run `npm run package` from the generated repository to prepare its standalone HTTPS runtime. The generated README documents the release settings. See [ADR 0010](docs/adr/0010-business-app-template.md).

### Open the app in Studio

Open `studio.code-workspace` from a generated application repository in VS Code. Run **Tasks: Run Task** and select the template’s install task, then use **Tasks: Run Build Task** to build the app. The Business workspace also includes migration and start tasks. These tasks run on demand from the application folder. They require Node.js 22 on the local path.

The generated `AGENTS.md` is the shared source of coding-agent instructions. `CLAUDE.md` imports it and the Copilot instructions point to it. Read the [Studio workspace decision](docs/adr/0009-studio-experience-workspace.md) for the template behavior.

### Provision through a GitHub App

The operator command creates a private repository from a GitHub template and registers its URL with the local catalogue. Apply the database migration and leave the loopback Control API running in local development mode.

Prepare the template with `node scripts/provision-app.mjs template-experience "Limestreet Experience Template"`. In the designated test organization, publish that generated tree on `main` and enable GitHub's template repository setting. Use a dedicated GitHub App installation with access to the template and the newly created repositories. GitHub documents the Repository creation write and Contents permission combination for template creation. The adapter also needs Contents write to initialize the generated app files. [GitHub template creation permissions](https://docs.github.com/en/rest/repos/repos#create-a-repository-using-a-template)

Set these environment variables for the operator process.

| Variable | Value |
|---|---|
| `LIMESTREET_GITHUB_CLIENT_ID` | GitHub App client ID |
| `LIMESTREET_GITHUB_INSTALLATION_ID` | Test installation ID |
| `LIMESTREET_GITHUB_PRIVATE_KEY_FILE` | Path to the App private key outside the checkout |
| `LIMESTREET_GITHUB_OWNER` | Destination test organization |
| `LIMESTREET_GITHUB_TEMPLATE_OWNER` | Template repository owner |
| `LIMESTREET_GITHUB_TEMPLATE_REPO` | Template repository name |
| `LIMESTREET_CATALOGUE_ORIGIN` | Optional loopback API origin. Defaults to `http://127.0.0.1:3000` |
| `LIMESTREET_GITHUB_PROVISION_STATE` | Optional operation state directory. Defaults to the ignored `.limestreet/provisioning/` |

```sh
node scripts/provision-github-app.mjs team-notes "Team Notes"
```

If a request fails after GitHub creates the repository, keep the operation state and rerun the same command with the same configuration. The adapter checks the saved marker, confirms the repository is private, and either resumes initialization or retries catalogue registration. A conflicting repository or catalogue entry requires operator review. See [ADR 0008](docs/adr/0008-github-app-provisioning.md).

## OIDC sign-in

1. Register a confidential OpenID Connect web client with the provider. Enable Authorization Code with S256 PKCE and `client_secret_basic`. Register the exact callback URI `http://127.0.0.1:4200/api/v1/auth/callback` for local development.
2. Configure the provider to include a `limestreet_roles` array claim in ID tokens for this client. Assign `reader` for catalogue access, `registrar` to also register apps, or `publisher` for catalogue access and release promotion and rollback. Roles can be combined. Users without either grant cannot access the catalogue.
3. In the ignored `.env`, set `AUTH_MODE=oidc`, `HUB_ORIGIN=http://127.0.0.1:4200`, `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` and `SESSION_SECRET`. Generate a session secret with `openssl rand -hex 32`. The issuer can use HTTP only on loopback during local development. To serve the same Hub on additional HTTPS origins, set `HUB_ADDITIONAL_ORIGINS` to a comma-separated allowlist.
4. Apply `npm run db:migrate` and start both workspaces. Open the Hub using the exact configured origin. Sign in through the provider. Sign-out ends the Hub session. The provider may still have an active session.

For an HTTPS setup, serve the built Hub and proxy `/api/**` under the configured HTTPS origins. Register `<origin>/api/v1/auth/callback` for every origin. If Google Drive or client-logo OAuth is enabled, also register `<origin>/api/v1/drive/callback` and `<origin>/api/v1/client-logos/callback` with its Google web client. Set `NODE_ENV=production` and configure a trusted loopback reverse proxy to overwrite `X-Forwarded-Proto` and `X-Forwarded-Host` from the actual connection. Restrict direct access to the API. Identity-provider and proxy verification, audit and the remaining production controls still gate shared access. Sessions, login state and mutation checks are bound to the hostname that started the request.

## Verification

- `npm run build` builds both workspaces. Run `npm run build -w @limestreet/hub` or `npm run build -w @limestreet/control-api` to build either independently.
- `npm test` runs the foundation and registration validation tests without PostgreSQL, including validation of the Discussion Studio YAML manifest against the v1alpha1 JSON Schema.
- `npm run test:integration` uses the configured PostgreSQL server and creates isolated schemas for registry and OIDC integration tests. The OIDC suite starts a loopback issuer fixture. Use a disposable development database and a role with schema creation permissions.
- `npm audit --audit-level=high` checks the locked dependency tree.

### Desktop browser evidence

With the local PostgreSQL service running, install the Playwright Chromium binary with `npx playwright install chromium` and run `npm run test:browser`. Set `PLAYWRIGHT_CHANNEL=chrome` to use an installed desktop Chrome. The suite starts its own loopback Hub on port 4210 and uses synthetic Hub responses. The packaged Business cases use OpenSSL on the local path to create a temporary HTTPS certificate for the app and the OIDC provider fixture. It also uses an isolated PostgreSQL schema.

Playwright saves the report to `dist/playwright-report/` and screenshots to `dist/playwright-results/`. Open the report with `npx playwright show-report dist/playwright-report`. See [the desktop cases and saved screenshots](docs/TESTING_DASHBOARD.md#desktop-playwright-evidence--1-december-2026).

See [architecture](ARCHITECTURE.md), [build plan](BUILD_PLAN.md), and [coding agent instructions](AGENTS.md).

## Deploy an app with a backend to Azure staging

Generated apps with a backend include `.github/workflows/deploy.yml`, which deploys to staging on every push to `main`. Before the first deploy, push the app to its own GitHub repository. Set `AZURE_STAGING_RESOURCE_GROUP`, `AZURE_STAGING_APP` (the platform Container App) and `LIMESTREET_APP_DOMAIN` in `.env`. Then preview the plan from the platform checkout:

```sh
npm run app:azure -- programme-portal "Programme Cockpit" --repo limestreet-platform/programme-portal
```

Add `--yes` to apply. The command needs `az` signed in with rights to create resources and Entra app registrations, `gh` with admin access to the app repository, and Docker. It reads the local app checkout at `../<app-id>`; use `--source` to point elsewhere. It discovers the Container Apps environment, registry, pull identity and PostgreSQL server from the platform app, then:

1. Creates an Entra app registration with `business_reader` and `business_editor` roles and the callback `https://<app-id>.<domain>/api/auth/callback`. It assigns both roles to you.
2. Runs a one-shot private job that uses a temporary Entra PostgreSQL administrator to create the app login and its own database. Other logins cannot connect to that database. The job, the administrator grant and the temporary identity are removed afterwards.
3. Builds the first image from the local checkout and creates the Container App with the database URL, client secret and session key stored as Container App secrets.
4. Creates a deploy identity trusted only for the repository's `main` branch. It gets AcrPush on the registry and Container Apps Contributor on this app only. It also sets the repository variables used by the workflow.
5. Prints a CNAME record pointing to the Container App and an `asuid` TXT record. Add both at your DNS provider and rerun the command. It then binds the domain with an Azure-managed certificate.

Each app gets its own Container App (0.25 vCPU, 0.5 GiB, one replica) in the shared environment. The platform Hub stays on Front Door; app subdomains bind directly to their Container Apps because the app checks the request host. See [ADR 0020](docs/adr/0020-business-app-staging.md).

## Business Notes staging deployment

Package the generated app and put the release directory at `release/` in a clean Docker build context. Build the Linux AMD64 image with `docker build --platform linux/amd64 -f deploy/business.Dockerfile -t business-notes <build-context>`. The image runs database migrations on startup and serves port 8080 through trusted HTTPS ingress. The generated README documents the application environment.

Use the dedicated Business Notes hostname and Entra callback, a Business-only database login and the app's confidential client. Set the database URL and client credential through deployment secrets. Enable HTTPS ingress and configure a TCP readiness probe for the private listener. Verify public readiness separately on the HTTPS origin at `/api/health`. See the [staging preflight](docs/TESTING_DASHBOARD.md#business-azure-staging-preflight--1-december-2026).

## Staging deployment

`bash deploy/package.sh /absolute/path/to/limestreet.zip` creates a release archive with the built Hub, Control API, migrations, build metadata, and locked production dependencies. Because the Control API depends on native modules (`sharp`), package on linux-x64 with glibc, as CI does; other hosts are rejected. Extract it and run `node deploy/start.cjs` on Node.js 22. The launcher applies migrations before opening the configured `PORT` and serves the Hub and API under the allowlisted origins. Place it behind an ingress that terminates TLS and enforces HTTPS. Set `NODE_ENV=production`, `AUTH_MODE=oidc`, and configure the primary external HTTPS Hub origin, optional comma-separated `HUB_ADDITIONAL_ORIGINS`, issuer, confidential client and session secret. Supply PostgreSQL connection settings through the environment and enforce certificate verification with `PGSSLMODE=verify-full`.

For Microsoft Entra ID, use a single-tenant web app registration, the tenant's v2.0 issuer and every configured Hub callback URI. Define user app roles with the values `reader`, `registrar` and `publisher`, and set `OIDC_ROLES_CLAIM=roles`. Assign roles only to staging users or groups. Other OIDC providers can supply the existing `limestreet_roles` claim.

Publishers can assign and remove these roles, and the Business app roles, from the Hub **People & access** page once a dedicated managed identity with Microsoft Graph permissions is configured through `ACCESS_IDENTITY_CLIENT_ID` and `ACCESS_APPS`. The [access management guide](docs/ACCESS_MANAGEMENT.md) covers that setup and the equivalent Entra admin center steps. See [ADR 0022](docs/adr/0022-hub-access-management.md).

To deploy the release as an OCI image, unpack the ZIP into a `release/` directory under a clean build context. Build with `docker build --platform linux/amd64 -f deploy/Dockerfile -t limestreet-staging <build-context>`. The container listens on port 8080. Configure secrets at deployment time.

## Static reference preview

Run `node scripts/build-reference-release.mjs` from a clean checkout. It copies the standalone Discussion Studio page to `dist/discussion-studio/site/` and writes the source commit and page SHA-256 to `dist/discussion-studio/release.json`. The output directory must be new. Pass a new directory as the first argument to build another copy. The same artifact is available from the GitHub Actions run.

For a local preview, serve only the site directory on its own loopback port, for example `python3 -m http.server 4300 --bind 127.0.0.1 --directory dist/discussion-studio/site`.

### Host the reference preview in Azure

Use a dedicated Azure Storage static website that serves only synthetic Discussion Studio files. The website origin is publicly readable. Authenticate to Azure CLI with an identity that can read the storage account and write blobs in its static website container. Set `AZURE_SUBSCRIPTION`, `AZURE_RESOURCE_GROUP` and `AZURE_STORAGE_ACCOUNT`.

```sh
node scripts/deploy-reference-release.mjs preview /path/to/extracted-ci-artifact
node scripts/deploy-reference-release.mjs promote <full-source-commit-sha>
node scripts/deploy-reference-release.mjs status
node scripts/deploy-reference-release.mjs rollback
```

Preview verifies the downloaded artifact and the hosted page. Promotion points the website root at the same verified bytes. Rollback switches to the previous release. If a concurrent promotion changes the pointer, Azure rejects the write. Run `status` before retrying.

### Manage the reference release in the Hub

The staging landing page links to the signed-in catalogue, plan and Releases views. Releases lists Discussion Studio previews and recent pointer versions. The Publisher role can promote a verified preview or roll back to the previous release. The separate CLI remains responsible for uploading build artifacts.

To enable this view, deploy in OIDC mode with an Azure managed identity scoped to read and write the reference site's static website container. Enable Blob versioning on that account. Set `REFERENCE_STORAGE_ACCOUNT`, `REFERENCE_SITE_ORIGIN` and `REFERENCE_IDENTITY_CLIENT_ID`. Local mode leaves the adapter disabled. History starts with the current live pointer and includes subsequent changes made after storage versioning is enabled.

### GitHub Actions deployment to Azure staging

A push to `main` runs locked installation, both builds, tests and the dependency audit before packaging the Hub and API. Once configured, the staging job publishes an OCI image, deploys its digest to the existing Container App, and checks the active revision and HTTPS API. Pull requests run CI. Superseded commits skip deployment.

The packaged Hub uses content-hashed JavaScript and CSS filenames. These public bundles support gzip and are cached for one year; HTML, API responses and unversioned assets retain `no-store`. Publishing new bundles changes their filenames, so old cached versions cannot mask an update.

Configure repository Actions variables `AZURE_STAGING_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `AZURE_STAGING_RESOURCE_GROUP`, `AZURE_STAGING_REGISTRY` and `AZURE_STAGING_APP`. Use a dedicated Azure workload identity with an OIDC credential for only `repo:limestreet-platform/platform:ref:refs/heads/main`, `AcrPush` scoped to the staging registry, and `Microsoft.App/containerApps/read` and `Microsoft.App/containerApps/write` scoped to the staging app. The staging job stays disabled until the client ID variable is set.

The workflow updates the image and revision suffix while preserving the rest of the app template. It reports a failed or unverified revision in GitHub Actions. Review migration compatibility before restoring an older platform image.
