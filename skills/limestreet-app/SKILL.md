---
name: limestreet-app
description: Set up, run and deploy a Limestreet application from its own repository. Use when asked to create, clone, set up, run locally, push or deploy an app registered in the Limestreet catalogue, or when a repository contains a limestreet.yaml manifest.
---

# Limestreet application setup

A Limestreet application is registered in the Limestreet catalogue and lives in its own Git repository, next to a checkout of the Limestreet platform. The platform provides the scripts that create, prepare and deploy the app. App code never goes into the platform repository.

The request should give you the application's **ID**, **name**, and its **repository URL** if one exists. The catalogue setup page at `/catalogue/<app-id>/setup` shows the same details. If the ID is missing, ask before you start. This skill covers applications only. A catalogue **page** is a route in the Hub, built in the platform checkout with `node scripts/setup-page.mjs <id> "<name>"`.

## Ground rules

- Ask the user before any step that acts outside this machine: creating or pushing a GitHub repository, creating Azure resources, changing DNS or starting a deployment. Reading state is fine.
- Never change the app ID, requested capabilities or the hosting boundary in `limestreet.yaml` without the user's approval.
- Keep secrets, client data and employer-owned code out of every repository. `.env` files stay local and untracked. Do not print secrets or tokens.
- Use synthetic data only. Keep local services bound to `127.0.0.1`.
- Report command failures honestly with the relevant output. Do not claim a step worked without evidence.

## 1. Check the tools

Every app needs Node.js 22, Git and the GitHub CLI signed in to the user's organization:

```sh
node --version && git --version && gh auth status
```

Every application needs Docker running and the Azure CLI for staging:

```sh
docker info --format "{{.ServerVersion}}" && az account show --query name -o tsv
```

If a tool is missing or signed out, tell the user what to install or sign in to, then stop.

## 2. Find the platform checkout

Look for a directory that contains `scripts/setup-app.mjs` and `packages/application-manifest/schema.json`. Check the current directory, its parent, and sibling directories named `platform`. If there is none, ask the user where it is or whether to clone `https://github.com/limestreet-platform/platform.git`. After cloning, run `npm ci` in the checkout.

Run the commands below from the platform checkout unless a step changes directory. The app repository lives next to it at `../<app-id>`.

## 3. Create or clone the app repository

Quote the app name for the shell.

- **The app has a repository URL:** clone it, then prepare it.
  ```sh
  git clone <repository-url> ../<app-id> && node scripts/setup-app.mjs [--backend] <app-id> "<app name>"
  ```
- **No repository yet:** create it from the template. The script is safe to rerun.
  ```sh
  node scripts/setup-app.mjs [--backend] <app-id> "<app name>"
  ```

Pass `--backend`, because every application has a server and database. The script checks that an existing directory's `limestreet.yaml` matches the ID and backend setting. It then installs and builds the app. It also writes a local `.env` with a generated database password, starts the app's own PostgreSQL with Docker and runs the migrations.

## 4. Run it locally

- **Backend app:** `cd ../<app-id> && npm start`, then open the local address the setup script printed.
- **No backend:** serve `dist/` with the command the setup script printed, for example `python3 -m http.server <port> --bind 127.0.0.1 --directory dist`.

Confirm the page loads (and `/api/health` responds for backend apps) before you report success. Tell the user the local address.

From here, read the app's own `AGENTS.md`, `README.md` and `limestreet.yaml` before changing code. VS Code users can open `studio.code-workspace` for the install, build, migrate and start tasks.

## 5. Push to GitHub (ask first)

Only for apps without a repository URL. Ask for the GitHub organization, then:

```sh
cd ../<app-id> && git add -A && git commit -m 'Initial commit' && gh repo create <org>/<app-id> --private --source . --push
```

Check that `.env` was not committed.

## 6. Azure staging (backend apps, ask first)

Staging serves the app at `https://<app-id>.<domain>` from its own Container App and database. It is done once per app; afterwards every push to `main` deploys.

1. The platform checkout's `.env` (not the app's) needs `AZURE_STAGING_RESOURCE_GROUP`, `AZURE_STAGING_APP` and `LIMESTREET_APP_DOMAIN`. Ask the user for missing values.
2. Preview the plan. It only reads Azure and GitHub:
   ```sh
   npm run app:azure -- <app-id> "<app name>" --repo <org>/<app-id>
   ```
3. Show the user the plan. Only with their explicit approval, create the resources by rerunning the command with `--yes`. It prints a CNAME and an `asuid` TXT record.
4. The user adds the DNS records. When `dig +short CNAME <app-id>.<domain>` and `dig +short TXT asuid.<app-id>.<domain>` resolve, rerun the `--yes` command to bind the domain with a managed certificate.
5. Start the first deployment and follow it:
   ```sh
   cd ../<app-id> && gh workflow run deploy.yml --ref main && sleep 5 && gh run watch
   ```

Apps without a backend have no automated deployment yet. Their built `dist/` directory is hosted on its own origin.

## Finish

Summarize what you did, the local address, the repository URL, and anything the user still has to do, such as DNS records or approvals you did not get.
