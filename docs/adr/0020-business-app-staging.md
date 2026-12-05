# ADR 0020 — Business app staging deployment

Registered Business apps deploy from their own repositories, not from the platform repository. Each generated app includes a GitHub Actions workflow and a Dockerfile. Pull requests build the image. Pushes to `main` push it to the shared registry and roll out a new revision of the app's Container App.

`scripts/provision-azure-app.mjs` creates the staging resources once per app. It discovers the shared Container Apps environment, registry, image pull identity and PostgreSQL server from the platform Container App, so each app reuses the staging network and registry. Each app gets:

- its own Container App (0.25 vCPU, 0.5 GiB, one replica);
- a PostgreSQL login that owns a separate database, with `CONNECT` revoked from `PUBLIC`;
- an Entra app registration with `business_reader` and `business_editor` roles;
- a deploy identity.

The deploy identity trusts only GitHub OIDC tokens for the app repository's `main` branch. It uses the repository's immutable subject prefix when GitHub reports one. Its role assignments are AcrPush on the registry and Container Apps Contributor on that one app.

PostgreSQL is reachable only from the private network. The script therefore runs a one-shot Container Apps job that uses the current platform image's `pg` client. It temporarily makes a managed identity the server's Entra administrator. The job creates the role, then creates or reassigns the database to that role. The script removes the job, the administrator grant and the identity, even if the job fails. If a role already exists, the job stops instead of resetting it.

Apps are served at `https://<app-id>.<domain>`. The Business runtime rejects requests whose `Host` differs from `APP_ORIGIN`. Front Door would forward the Container App host, so app subdomains bind directly to their Container App with an Azure-managed certificate. DNS is outside Azure. The script prints the CNAME and `asuid` TXT records, then binds the domain once both resolve. The platform Hub stays behind Front Door.

AcrPush lets each deploy identity push to any repository in the shared registry. Production needs per-app registries or repository-scoped tokens, approval gates, and actor-attributed audit.
