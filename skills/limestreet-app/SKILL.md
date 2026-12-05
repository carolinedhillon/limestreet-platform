---
name: limestreet-app
description: Set up, build, run and deploy Limestreet catalogue entries. Use when asked to create, clone, set up, run locally, push or deploy a Limestreet application or Hub page registered in the Limestreet catalogue, or when a repository contains a limestreet.yaml manifest.
---

# Limestreet pages and applications

The Limestreet catalogue holds two kinds of entry:

- A **page** is a route in the Limestreet Hub. It lives in the platform repository and ships with the Hub, so it has no repository, sign-in or database of its own.
- An **application** has its own private repository next to the platform checkout, a Node.js server, its own PostgreSQL database, Reader and Editor roles, and its own Azure Container App. Its code never goes into the platform repository.

The request should give you the entry's **ID**, **name**, **type** (page or application) and, for an application, its **repository URL** if one exists. The catalogue setup page at `/catalogue/<id>/setup` shows the same details. If the ID or type is missing, ask before you start.

## Ground rules

- Ask the user before any step that acts outside this machine: pushing to GitHub, opening a pull request, creating a repository or Azure resources, changing DNS or starting a deployment. Reading state is fine.
- Pushes to the platform repository's `main` branch deploy the Hub. Never push to it directly; work on a branch and open a pull request when the user agrees.
- Never change an application's ID, requested capabilities or hosting boundary in `limestreet.yaml` without the user's approval.
- Keep secrets, client data and employer-owned code out of every repository. `.env` files stay local and untracked. Do not print secrets or tokens.
- Use synthetic data only. Keep local services bound to `127.0.0.1`.
- Report command failures honestly with the relevant output. Do not claim a step worked without evidence.

## Find the platform checkout

Look for a directory that contains `scripts/setup-app.mjs`, `scripts/setup-page.mjs` and `apps/hub`. Check the current directory, its parent, and sibling directories named `platform`. If there is none, ask the user where it is or whether to clone `https://github.com/limestreet-platform/platform.git`. After cloning, run `npm ci` in the checkout.

Run the commands below from the platform checkout unless a step changes directory. Quote names for the shell.

## Pages

1. **Check the tools:** `node --version && git --version && gh auth status`. Node.js 22 is required.
2. **Start a branch:** `git switch -c page/<id>`.
3. **Scaffold the route.** It creates `apps/hub/src/pages/<id>/` with a placeholder component and adds the route to `apps/hub/src/pages/registry.ts`. It is safe to rerun.
   ```sh
   node scripts/setup-page.mjs <id> "<name>"
   ```
4. **Build the page** in `apps/hub/src/pages/<id>/`. Read the platform's `AGENTS.md` first, and the Limestreet UX skill at `.agents/skills/limestreet-ux/SKILL.md` before changing the interface. Keep the placeholder component's selector, class name and registry entry. Use Angular standalone components, the shared `ls-page-heading` and Hub styles, and the Control API under `/api/v1` for data. Shared Hub or API changes need the user's approval.
5. **Run it locally.** Start the Control API with `npm run dev:api` and the Hub with `npm run dev:hub` in separate terminals, then open `http://127.0.0.1:4200/<id>`. Confirm the page renders and appears in the Hub sidebar.
6. **Check the build:** `npm run build -w @limestreet/hub && npm test`. Add a Playwright case in `tests/browser/` when the page has interactive behavior.
7. **Share it (ask first).** Commit only the page and its registry entry, then open a pull request. The page deploys with the Hub after the pull request is merged.
   ```sh
   git add apps/hub/src/pages && git commit -m 'feat: add the <name> page' && gh pr create --fill
   ```

## Applications

### 1. Check the tools

```sh
node --version && git --version && gh auth status && docker info --format "{{.ServerVersion}}" && az account show --query name -o tsv
```

Applications need Node.js 22, Git, the GitHub CLI signed in to the user's organization, Docker running for the local database, and the Azure CLI for staging. If a tool is missing or signed out, tell the user what to install or sign in to, then stop.

### 2. Create or clone the repository

The repository lives next to the platform checkout at `../<id>`.

- **The application has a repository URL:** clone it, then prepare it.
  ```sh
  git clone <repository-url> ../<id> && node scripts/setup-app.mjs --backend <id> "<name>"
  ```
- **No repository yet:** create it from the template. The script is safe to rerun.
  ```sh
  node scripts/setup-app.mjs --backend <id> "<name>"
  ```

Always pass `--backend`. The script checks that an existing directory's `limestreet.yaml` matches the ID, then installs and builds the application, writes a local `.env` with a generated database password, starts the application's own PostgreSQL with Docker and runs the migrations.

### 3. Run it locally

```sh
cd ../<id> && npm start
```

Open the local address the setup script printed and check that `/api/health` responds before you report success. Tell the user the local address.

From here, read the application's own `AGENTS.md`, `README.md` and `limestreet.yaml` before changing code. VS Code users can open `studio.code-workspace` for the install, build, migrate and start tasks.

### 4. Push to GitHub (ask first)

Only for applications without a repository URL. Ask for the GitHub organization, then:

```sh
cd ../<id> && git add -A && git commit -m 'Initial commit' && gh repo create <org>/<id> --private --source . --push
```

Check that `.env` was not committed.

### 5. Azure staging (ask first)

Staging serves the application at `https://<id>.<domain>` from its own Container App and database. It is done once per application; afterwards every push to its `main` branch deploys.

1. The platform checkout's `.env` (not the application's) needs `AZURE_STAGING_RESOURCE_GROUP`, `AZURE_STAGING_APP` and `LIMESTREET_APP_DOMAIN`. Ask the user for missing values.
2. Preview the plan. It only reads Azure and GitHub:
   ```sh
   npm run app:azure -- <id> "<name>" --repo <org>/<id>
   ```
3. Show the user the plan. Only with their explicit approval, create the resources by rerunning the command with `--yes`. It prints a CNAME and an `asuid` TXT record.
4. The user adds the DNS records. When `dig +short CNAME <id>.<domain>` and `dig +short TXT asuid.<id>.<domain>` resolve, rerun the `--yes` command to bind the domain with a managed certificate.
5. Start the first deployment and follow it:
   ```sh
   cd ../<id> && gh workflow run deploy.yml --ref main && sleep 5 && gh run watch
   ```

## Finish

Summarize what you did, the local address, the branch, pull request or repository URL, and anything the user still has to do, such as DNS records or approvals you did not get.
