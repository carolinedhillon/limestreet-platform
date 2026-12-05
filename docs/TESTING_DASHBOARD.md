# Sprint 1 testing dashboard

In the Hub, open **Testing** from the navigation or **Plan & progress**. The view reads a versioned results snapshot. Update the [case records](../apps/hub/src/pages/testing/testing-cases.ts) with the new execution date, outcome and evidence after each verification round.

**Initial baseline** · 30 November 2026 · `sprint-1/foundation` · `a8912e9`

**Baseline CI passed** · 4/4 unit and foundation tests · 1/1 PostgreSQL integration test · Chrome smoke checks passed. [GitHub Actions evidence](https://github.com/limestreet-platform/platform/actions/runs/46515786613)

| Objective | What shipped | Test result |
|---|---|---|
| 1. Build validation | Independent Angular Hub and NestJS Control API workspaces | **Pass** · Both built on Node.js 22 locally and in CI. |
| 2. Compilation and dependencies | Supported Node.js 22 setup and Angular development configuration | **Pass** · Clean Node.js 22 install and compilation. The initial Angular build stalled under Node.js 23. |
| 3. Dependency lockfile | Root npm workspace lockfile and locked CI install | **Pass** · `npm ci` succeeded locally and in CI. |
| 4. Frontend and backend integration | Hub proxies catalogue requests to the Control API | **Pass** · Proxy smoke checks and Chrome verified listing, registration, persistence on reload, and duplicate feedback. |
| 5. Enterprise Hub design | White catalogue, dark green navigation, responsive layout, and form feedback | **Pass · browser smoke** · Desktop and 375 px mobile checks passed, including no horizontal overflow at 375 px. |
| 6. PostgreSQL registry | Durable catalogue records and database-enforced unique application IDs | **Pass** · PostgreSQL 17 integration test verified validation, concurrent registration yielding HTTP 201 and 409, and persistence across API restarts. |
| 7. Migrations and seed | Versioned SQL, migration tracking and locking, and Discussion Studio seed | **Pass** · Integration test verified concurrent migration runs and repeatable seeding with one sample record. |
| 8. Local development | Compose PostgreSQL, loopback bindings, environment example, and setup commands | **Pass** · Local Compose brought PostgreSQL 17 to healthy. Migrations, seeding and the registry integration test passed against it. |
| 9. Automated tests | Unit and foundation checks, PostgreSQL integration test, and CI audit gate | **Pass** · Latest local run passed 7/7 unit and foundation tests and 1/1 integration test. Audit passed the high-severity gate and reported moderate Angular CLI transitive findings. Chrome checks were run separately. |
| 10. Documentation | Build plan, architecture, setup guide, and PostgreSQL ADR | **Reviewed** · Documentation records the implemented scope and remaining release gates. |

## Verification follow-up · 30 November 2026

| Check | Result | Reproduce |
|---|---|---|
| Application manifest (LS-003) | Passed. Discussion Studio YAML satisfies the complete v1alpha1 schema. Negative tests cover invalid schema fields and duplicate YAML keys. | `npm test` |
| Local Compose (LS-002) | Passed. A temporary Compose project reached healthy PostgreSQL 17 and passed migrations, seeding and the registry integration test. | Follow the [local setup](../README.md#local-development) and run `npm run test:integration`. |

## Identity and access (LS-005)

| Session | List applications | Register an application |
|---|---|---|
| Anonymous | HTTP 401 | HTTP 401 |
| Signed in without a recognized role | HTTP 403 | HTTP 403 |
| Reader | HTTP 200 | HTTP 403 |
| Registrar | HTTP 200 | HTTP 201 for a valid new record |

**Automated verification** · The OIDC and registry integration suites passed against PostgreSQL 17. The OIDC fixture exercised PKCE, invalid signatures, issuer, audience, nonce, expiry and callback state, plus session rotation, cross-origin mutation rejection and sign-out.

**Chrome smoke checks** · The Hub hid the catalogue from an ungranted user, hid registration from a reader at 375 px, and let a registrar create an application. Sign-out returned all three roles to sign-in.

### HTTPS deployment-path smoke test · 30 November 2026

**Pass** · Tested commit `07b2be2` with the built Hub, the Control API in production mode, PostgreSQL 17, and a disposable Keycloak 26.4.7 realm. The Hub and issuer used distinct HTTPS origins. The loopback reverse proxy terminated TLS and overwrote forwarded headers. [Keycloak container setup](https://www.keycloak.org/server/containers)

| Check | Result |
|---|---|
| Anonymous requests | Listing and registration both returned HTTP 401. |
| Keycloak sign-in and role claims | Chrome confirmed the expected catalogue access for ungranted, reader and registrar accounts. |
| Registration and request origin | The registrar created an application through the Hub. The API returned HTTP 403 for registration by lower-privileged accounts or from a different origin. |
| HTTPS session cookie | All signed-in accounts received the `__Host-ls_session` cookie with Secure, HttpOnly, SameSite=Lax and root path. |
| Sign-out | All three accounts returned to sign-in. The API returned HTTP 401 when the previous cookie was sent again. |

### Azure staging · 30 November 2026

The release built from `9770e8e` is running on Azure Container Apps in UK West, with Azure Database for PostgreSQL 17 on a private subnet. The app pulls the pinned AMD64 image from a private Azure Container Registry with a managed identity. HTTPS ingress routes the Hub and Control API under one origin. The Hub is configured to read the `roles` claim from a single-tenant Microsoft Entra app registration. [Staging Hub](https://limestreet-staging.bluecliff-2c6413b1.ukwest.azurecontainerapps.io/) · [Release CI](https://github.com/limestreet-platform/platform/actions/runs/46521031818)

| Check | Result |
|---|---|
| Release and database | The Azure revision reached Ready and returned healthy OIDC status after database migrations. Public PostgreSQL access is disabled. |
| Anonymous access | The Hub loaded over HTTPS. Catalogue reads and registration both returned HTTP 401 without a session. |
| Entra sign-in initiation | The deployed API redirected to Entra with the exact staging callback, authorization code flow, S256 PKCE, state and nonce. |
| HTTPS cookie and redirect | The staging login response set the Secure, HttpOnly, SameSite=Lax session cookie. Plain HTTP redirected to HTTPS. |
| Role configuration | Entra reader and registrar app roles were created, and the deployment account was assigned registrar. |
| Interactive Entra checks | The user confirmed Azure staging sign-in worked. Reader and ungranted role checks remain pending. |

Role changes take effect on the next sign-in or session expiry. Hub sign-out ends the Limestreet session. The identity provider can retain its own session.

### Hub catalogue and static reference release · 30 November 2026

| Check | Result |
|---|---|
| Hub redesign | Azure revision `limestreet-staging--0000001` served the updated catalogue bundle. The HTTPS, OIDC redirect, cookie and anonymous denial checks passed again. |
| Search and responsive layout | Chrome with fixture data verified case-insensitive search, profile filtering, the no-matches message, and no horizontal overflow at 320 px. |
| Standalone preview | Chrome opened the packaged Discussion Studio page on a different local origin and accepted notes without the Hub or Control API. |
| Builds and automated tests | Both builds, 8 unit and foundation tests, and 2 PostgreSQL integration tests passed. The reference release test verified source SHA, page SHA-256, and refusal to overwrite existing output. [CI run](https://github.com/limestreet-platform/platform/actions/runs/46524416854) |
| Reference release artifact | GitHub Actions uploaded the preview ZIP for commit `e480d17`. Hosted preview, promotion, rollback and GitHub App provisioning remain open. [Artifact download](https://github.com/limestreet-platform/platform/actions/runs/46524416854/artifacts/15428492219) |

### Navy Hub polish · 30 November 2026

The local Hub uses navy navigation, white panels and slate text. Chrome checks passed at 1,440 px and 320 px against the local seeded catalogue. Search, profile filtering, keyboard focus and registration field validation passed. Text samples exceeded 4.5:1 contrast, and the input border and focus ring exceeded 3:1 against white. Both workspaces built and all 8 unit and foundation tests passed.

### Hub progress and reference release controls · 30 November 2026

| Check | Result |
|---|---|
| Plan & progress | Azure revision `limestreet-staging--0000002` serves the direct progress route. Chrome checked local navigation at 1,440 px and 320 px. The OIDC integration test verified return to the progress view after sign-in. [Open staging progress](https://limestreet-staging.bluecliff-2c6413b1.ukwest.azurecontainerapps.io/?view=progress) |
| Release controls | Two CI-built Discussion Studio artifacts passed content verification, promotion and rollback through a local storage fixture. |
| Azure preview | Azure stores two versioned previews. The operator promoted the baseline, promoted the current release, rolled back to the baseline, then restored the current release. Chrome confirmed the final stable URL opened the expected build at 320 px. [Live app](https://stlsreference70cfukw.z35.web.core.windows.net/) · [Versioned preview](https://stlsreference70cfukw.z35.web.core.windows.net/preview/e7f2ee79cb68c56e91e32e169c2e3beea248a3c6/index.html) |
| CI | Both builds, 9 unit and foundation tests, and both PostgreSQL integration tests passed. [CI run](https://github.com/limestreet-platform/platform/actions/runs/46527337700) |

### Landing page and Hub publishing controls · 30 November 2026

| Check | Result |
|---|---|
| Landing and workspace | The public landing page went live on Azure revision `limestreet-staging--0000004`. Catalogue, Releases and Plan & progress remain behind sign-in. Chrome checked the landing at 1,440 px and 320 px. [Landing page](https://limestreet-staging.bluecliff-2c6413b1.ukwest.azurecontainerapps.io/) |
| Publisher permissions | The integration test verified that readers and registrars could not publish, a publisher could promote and roll back, and cross-origin, stale and altered releases were rejected. |
| Release UI | Chrome fixtures verified reader-only history, publisher confirmation, promotion, rollback and keyboard focus. |
| Azure release adapter | Blob versioning is enabled and the staging account has the Entra Publisher role. Live Hub operations await the managed identity's container-scoped storage role. |
| CI | Both builds, 9 unit and foundation tests, and both PostgreSQL integration tests passed. [CI results](https://github.com/limestreet-platform/platform/actions/runs/46530637706) |

### Azure CI/CD · 30 November 2026

| Check | Result |
|---|---|
| CI build and package | GitHub Actions passed both builds, 11 tests and the high-severity audit gate. The staging ZIP was downloaded and passed an archive integrity check. [Pipeline run](https://github.com/limestreet-platform/platform/actions/runs/46531312562) |
| Deployment script | A local command fixture verified superseded-commit skipping, digest-based image selection, template preservation and readiness checks. Azure returned a registry token through the documented exchange using the existing operator session. |
| Live pipeline deployment | The dedicated GitHub OIDC identity is scoped to the staging registry and `limestreet-staging` Container App. Build and tests, the high-severity audit gate and Azure deployment passed in run `46765969272`. Revision `limestreet-staging--c0a13c3eb6561-r46765969272-1` is active and healthy, `/api/v1/health` returned `{"status":"ok","mode":"oidc"}`, and anonymous `/api/v1/releases` returned 401. The federated subject is pinned to GitHub Actions' exact repository-ID assertion for the foundation branch. |

For subsequent Sprint 1 changes, record the verified commit, dated test evidence, and any checks still pending.

### Hub Testing view · 1 December 2026

| Check | Result |
|---|---|
| Test list and filters | Local Chrome at 1,440 px and 320 px confirmed navigation from Plan & progress, all 20 cases, correct totals, all status filters, the empty state, evidence links and no horizontal overflow. |
| Hub access and sign-in return | Chrome session fixtures confirmed that signed-out and ungranted users receive the appropriate access prompts. The OIDC integration suite verified return to Testing after sign-in and fallback to the catalogue for an unrecognized destination. |
| Local builds and automated tests | Both Node.js 22 builds, 9 unit and foundation tests, and 2 PostgreSQL integration tests passed. |

### Executive plan and Operations · 1 December 2026

| Check | Result |
|---|---|
| Executive plan | Chrome at 1,440 px and 320 px verified the executive brief, release gates, expandable milestones and navigation into Operations. |
| Service cockpit | Chrome verified live local health, refresh, and simulated API and registry failure and recovery. The PostgreSQL integration test made the catalogue relation temporarily unavailable in an isolated schema, then restored it and confirmed recovery. |
| Access | Local OIDC integration verified anonymous HTTP 401, ungranted HTTP 403, and reader access with the reference fixture's live release pointer. Sign-in returned to Operations. |
| Build provenance | The release ZIP passed its integrity check. The extracted API exposed its build commit and timestamp, the supplied fixture revision and deployment timestamp, and a separate process start time. |
| Local build and automated tests | Both builds, all 9 unit and foundation tests, and both PostgreSQL integration suites passed. |

### Packaged platform rehearsal · 1 December 2026

| Check | Result |
|---|---|
| Release archive | Built from clean sprint commit `aea9d20e06abf1acef9dc485ddea27292117751f` with locked dependencies. The ZIP passed its integrity check. SHA-256 `5f7ee8447130e6fa66a89bee88d393b8cb912fecdb0c75defb8f789d765a8692`. |
| HTTPS startup | Launched the extracted archive in production mode behind a loopback HTTPS proxy. The launcher applied migrations to an isolated local PostgreSQL schema. The public landing and API health endpoint responded successfully. |
| Operations and restart | Desktop Chrome showed a healthy registry, the source commit, and local revision `local-archive-aea9d20`. The deployment timestamp and Reader session survived a restart, and the API start time advanced. [Operations after restart](evidence/playwright/2026-12-01/hub-packaged-operations.png) |
| Access | The local OIDC fixture verified anonymous HTTP 401, an ungranted account receiving HTTP 403, and Reader access after sign-in. The session cookie was Secure and HttpOnly. |
| Automated coverage | Both builds passed. The clean checkout passed 17 unit and foundation tests, 4 PostgreSQL integration tests, and 7 desktop Playwright tests. |

### Local Discussion Studio release rehearsal · 1 December 2026

| Check | Result |
|---|---|
| Artifact and independent origin | The hosted preview for `8c836fa` matched its packaged SHA-256. Chrome opened it from a separate loopback origin at 320 px, accepted a synthetic note and made no requests to the Hub or Control API. Release metadata remained outside the served routes. |
| Stable URL | The local pointer fixture moved from `813627f` to `8c836fa` and back. Chrome followed the stable URL to the expected build after each transition. |
| Release and publisher tests | Both reference release tests and the PostgreSQL-backed OIDC publishing suite passed. They covered artifact integrity, idempotency, publisher grants and promotion and rollback history. |

### Live Hub publishing configuration · 1 December 2026

| Check | Result |
|---|---|
| Managed identity | Staging Container App `limestreet-staging` uses user-assigned identity client ID `6ccafa7a-f94b-443a-9cb9-b4916ad9f279` and has `Storage Blob Data Contributor` on storage account `stlsreference70cfukw`. |
| Runtime configuration | Revision `limestreet-staging--0000006` has `REFERENCE_STORAGE_ACCOUNT=stlsreference70cfukw`, `REFERENCE_SITE_ORIGIN=https://stlsreference70cfukw.z35.web.core.windows.net/`, and `REFERENCE_IDENTITY_CLIENT_ID=6ccafa7a-f94b-443a-9cb9-b4916ad9f279`. The revision is active and healthy. |
| Storage and preview | Blob versioning is enabled. The live and versioned preview digests match their hosted content SHA-256. The live pointer was restored to preview `e7f2ee79cb68c56e91e32e169c2e3beea248a3c6`; the previous preview is `e480d17f33a290f443b6973b99ffb991240b6db6`. |
| Status and controls | Live CLI status, promotion and rollback passed using `deploy-reference-release.mjs`; the stable URL followed each pointer. Signed Publisher sign-in succeeded in the live Hub. The UI promoted preview `e480d17f`, recorded it in deployment history, rolled back to `e7f2ee79`, and restored the live pointer. The anonymous `GET /api/v1/releases` correctly returned HTTP 401. |

### Minimal Hub design · 1 December 2026

Chrome verified the landing page, catalogue, Plan & progress, Testing, Operations and Releases at 1,440 px and 320 px. Checks covered accessible heading names, decorative icons, visible keyboard focus, the status filter, milestone expansion and layout without horizontal overflow.

### Material Icons, tooltips and status colors · 1 December 2026

Chrome verified all six Hub views at 1,440 px and 320 px. The icons loaded from the Hub origin. Icon-only controls had accessible names and tooltips that appeared on hover or focus and dismissed with Escape. Testing, Operations, and registration feedback displayed color alongside text. Each status color exceeded 4.5:1 contrast on the Hub background. Both builds and all 11 automated tests passed locally.

### Architecture view and More navigation · 1 December 2026

Chrome verified the primary links and More menu at 1,440 px and 320 px. The menu supported keyboard opening, Escape with focus return, outside-click dismissal, and navigation to Testing, Releases, and Architecture. Both architecture flows reflowed on mobile. The OIDC integration suite confirmed return to Architecture after sign-in. Both builds and all 11 automated tests passed locally.

### Transparent branding and revised navigation · 1 December 2026

Chrome verified the transparent header mark and the alpha channel of all three ICO sizes. The Hub served the favicon as an ICO, and the production build included it. Navigation passed at five widths from 320 px to 1,440 px, including current-page indication, keyboard opening, Escape, and focus return. Both local builds and all nine unit and foundation tests passed.

### Public landing and workspace navigation · 1 December 2026

Chrome checked the public menu and expanded content, the workspace sidebar, and top search at 1,440, 768, 375, and 320 px. Search opened a matching workspace page and applied an application name filter in the catalogue. The mobile sidebar and search suggestions supported Escape and focus return. Signed-out and ungranted session fixtures retained the existing access restrictions. Both builds and all 11 automated tests passed locally.

### Local repository provisioning · 1 December 2026

| Check | Result |
|---|---|
| Template contract | Automated tests verified Git initialization, manifest schema validation, safe display name rendering, invalid input rejection, and collision handling that preserves the existing repository. |
| Independent build | Team Notes passed an offline locked install and built its own `dist/index.html`. Chrome loaded it on a separate local origin at 320 px and confirmed that the manifest was outside the served site. |
| Platform verification | Both builds and all 11 unit and foundation tests passed locally. |

### GitHub App provisioning fixture · 1 December 2026

| Check | Result |
|---|---|
| Private creation and recovery | The local GitHub fixture verified the signed App JWT, private template request, non-forced initialization commit, and recovery after a lost creation response and a catalogue outage. One repository was created and initialized. |
| Conflicts | The adapter refused an unrelated repository, a conflicting catalogue entry, and an unexpected template snapshot. |
| Catalogue link | PostgreSQL integration verified validation and persistence across restart. Chrome showed the repository link on its catalogue record. |
| Builds and automated tests | Both platform builds, 14 unit and foundation tests, and 2 PostgreSQL integration tests passed locally. |
| Live GitHub App | Pending. The dedicated test installation and template settings are absent from the local environment. |

### Live GitHub App rehearsal · 1 December 2026

| Check | Result |
|---|---|
| Installation scope | Before provisioning, the App could access only `ls-experience-template`. After GitHub created the private rehearsal repository, the installation listed only those two repositories. |
| Private repository and recovery | GitHub created a private repository from the Experience template. The first run encountered HTTP 409 during initialization. Rerunning the saved operation initialized the same repository and registered it in the local catalogue. Replaying the completed operation left the branch and catalogue record unchanged. [Rehearsal repository](https://github.com/limestreet-platform/ls-provisioning-rehearsal) |
| Independent build | The cloned repository at `9e60398` passed `npm ci --offline --no-audit` and `npm run build` from its own working directory. |
| Delayed branch regression | The local fixture reproduces transient HTTP 409 responses on the default branch read and verifies that the command waits and creates one repository. |

### Experience Studio workspace · 1 December 2026

| Check | Result |
|---|---|
| Generated Studio workspace | A fresh Studio Notes repository included a relative workspace, on-demand offline install and build tasks, and instruction files for Codex, Claude Code, and Copilot. The tasks' npm commands ran from the generated repository and produced `dist/index.html`. |
| GitHub template compatibility | The local fixture checked both a template without Studio files and a current template. It also verified that an existing customized `AGENTS.md` survives a conflict. |
| Platform verification | Both builds and all 16 unit and foundation tests passed locally. |

### Local Business app template · 1 December 2026

| Check | Result |
|---|---|
| Generated repository | The Business template produced a valid standalone manifest, its own npm lockfile, app database configuration, and four Studio tasks. Both platform builds and all 17 unit and foundation tests passed. |
| Application UI and database | The generated Business Notes app installed from its own lockfile and ran with a dedicated loopback PostgreSQL container. Chrome saved and reloaded a synthetic note at 320 px and confirmed the app made no requests to the platform. |
| Persistence and request validation | All three PostgreSQL integration suites passed. The Business suite verified persistence across a process restart and migration replay. The API rejected cross-origin writes, blank notes, and oversized requests. |

### Business app OIDC and roles · 1 December 2026

| Check | Result |
|---|---|
| Identity and API roles | The local OIDC integration verified anonymous HTTP 401, ungranted HTTP 403, Reader read-only access, and Editor writes. Invalid signatures, audiences, nonces, expired tokens, state mismatch, and callback replay were rejected. |
| Migration and sessions | A note created on the original schema survived migration and restart. The Editor session survived a process restart and could no longer access notes after sign-out. |
| Browser | Chrome completed fixture sign-in and sign-out at 320 px. The Reader saw notes without the editing form, and the Editor saved a synthetic note. |
| Staging | Pending an independent HTTPS runtime and verification against the staging identity provider. |

### Business HTTPS package rehearsal · 1 December 2026

| Check | Result |
|---|---|
| Standalone release | Generated Business Notes from the template, built its browser assets, and packaged the runtime scripts, SQL migrations and lockfile. A separate release directory installed its locked dependencies and ran without the Hub or Control API. |
| HTTPS and data | Started the package in production mode over loopback HTTPS with the fixture issuer and an isolated PostgreSQL schema. The HTTPS readiness check passed and the browser received a Secure, HttpOnly, SameSite=Lax session cookie. HTTP production startup was rejected. |
| Role access | Anonymous note access returned HTTP 401 and an ungranted account returned HTTP 403. The Reader could list notes and received HTTP 403 for writes. The Editor saved a synthetic note. [Reader](evidence/playwright/2026-12-01/business-https-reader.png) · [Editor](evidence/playwright/2026-12-01/business-https-editor.png) |
| Restart and tests | The Editor session and note persisted after restart and migration replay. Signing out removed note access. Both platform builds passed, with 17 unit and foundation tests, 4 PostgreSQL integration tests and 7 desktop Playwright tests. |
| Live staging | Pending a dedicated HTTPS host, PostgreSQL database, confidential OIDC client, and role verification with staging accounts. |

### Business Azure staging preflight · 1 December 2026

| Check | Result |
|---|---|
| Private image | Built the Linux AMD64 container image and uploaded `acrlimestreet70cfukw.azurecr.io/business-notes:ingress-20261201`. Azure reported digest `sha256:ee31bb6a9a338289aa0cd6a8ebf58fd2e6738a387e8ed362eb811c3322e7c2fa`. |
| Database | Created the empty `business_notes_staging` database on the existing private UK West PostgreSQL server. Password and Microsoft Entra authentication are enabled. The Business-only password login passed a private-network connection and schema-permission check. Runtime database secrets are configured on the deployed Container App. |
| Identity | Created the single-tenant **Limestreet Business Notes Staging** registration and corresponding enterprise application with `business_reader` and `business_editor`. The registered callback is `https://limestreet-business-notes.bluecliff-2c6413b1.ukwest.azurecontainerapps.io/api/auth/callback`. |
| Ingress rehearsal | The local HTTPS proxy run verified the private listener's scheme check, secure cookies, Reader and Editor access, an ungranted account, anonymous denial, restart and sign-out. Both builds and all 29 automated tests passed. [Reader](evidence/playwright/2026-12-01/business-ingress-reader.png) · [Editor](evidence/playwright/2026-12-01/business-ingress-editor.png) |
| Live verification | Deployed revision `limestreet-business-notes--0000001` is healthy at `https://limestreet-business-notes.bluecliff-2c6413b1.ukwest.azurecontainerapps.io/`. `/api/health` returned 200 and `/api/notes` returned 401 anonymously. Tarun Dhilon is assigned both `business_reader` and `business_editor`; live browser checks verified the Reader view, Editor note-form view and the no-role denial state. The account roles were restored after the temporary ungranted test. |

### Azure staging PostgreSQL authentication · 1 December 2026

| Check | Result |
|---|---|
| Authentication and restart | Enabled Microsoft Entra alongside password authentication on the shared private PostgreSQL server after approval. Azure reported Ready with both methods enabled. |
| Hub health | The staging Hub's public health endpoint returned HTTP 200 with OIDC mode after the change. |
| Business login | After explicit approval of the temporary Entra grant, a one-shot private Azure job created the `business_notes_staging_app` password login and verified TLS, Business schema DDL and the absence of server-admin, database-creation and role-creation privileges. The connection is recorded in the ignored local environment file. The confidential runtime secret is configured on the deployed Container App. |
| Cleanup | Revoked the temporary PostgreSQL administrator grant and confirmed that the bootstrap job and managed identity had been removed. The Hub health endpoint remained available. |

### Connector foundation · 1 December 2026

| Check | Result |
|---|---|
| Contracts | The API exposes GitHub repository and Azure Storage contracts with explicit credential types and approved scopes. |
| Secret handling | The API accepts secret references only for GitHub grants and stores no credential values. Azure Storage grants use managed identity and reject secret references. |
| Grant validation | Invalid connector IDs, applications, scopes and secret references are rejected; expiry values are normalized to ISO timestamps. |
| Authorization | Publishers receive `connector:manage`; readers and registrars do not. Catalogue readers can list grants for an application. |
| Persistence | PostgreSQL migration `004_connector_grants.sql` stores per-application scoped grants and cascade-deletes them with the application. |
| Verification | 20 unit tests and 3 PostgreSQL integration suites passed under Node.js 22 after the connector foundation was added. |

### Controlled execution foundation · 1 December 2026

| Check | Result |
|---|---|
| Typed contract | `reference-release.verify` version 1 accepts only an HTTPS preview URL and a 64-character SHA-256. Unsupported task types and shell/input contracts are rejected. |
| Queue lifecycle | PostgreSQL stores queued, leased, succeeded, failed and cancelled states. Queue leases use `FOR UPDATE SKIP LOCKED`, a two-minute expiry and worker identity checks. |
| Worker isolation | `scripts/execution-worker.mjs` performs only the allowlisted digest verification; it cannot execute shell commands or arbitrary code. |
| Audit | Submission, lease and completion events are stored transactionally in `execution_audit`. |
| Authorization | Publishers receive submission and audit permissions; the separate `worker` role may lease and complete tasks. |
| Verification | 21 unit and foundation tests plus 4 PostgreSQL integration suites passed under Node.js 22. |
| Live deployment | GitHub run `46768190277` deployed revision `limestreet-staging--c1e1ba7403fce-r46768190277-1`; `/api/v1/health` returned `{"status":"ok","mode":"oidc"}`. |

### Local agent foundation · 1 December 2026

| Check | Result |
|---|---|
| Enrolment | Publishers can create a named device with a pinned public key and receive a one-time credential. Credentials are stored only as SHA-256 hashes. |
| Activation | A matching credential activates the device; revoked devices cannot activate or poll. |
| Consent | Explicit per-device, per-task consent is required before a job enters the queue. |
| Signed jobs | The control plane Ed25519-signs canonical job envelopes and exposes its verification public key. The agent verifies the signature before acting. |
| Completion | A credentialed active device can complete only delivered jobs; completion is recorded in device and job audit events. |
| Revocation | Revocation marks the device revoked and cancels pending, queued and delivered jobs. |
| Verification | The Node.js 22 build, 21 unit tests and the local-agent PostgreSQL lifecycle test passed. |
| Live deployment | GitHub run `46769572705` deployed revision `limestreet-staging--c785a454b59fe-r46769572705-1`; health passed and `/api/v1/agents/signing-key` returned the persistent Ed25519 public key. |

### Governed AI gateway foundation · 1 December 2026

| Check | Result |
|---|---|
| Model allowlist | Only the `deterministic-evaluation` local model is enabled initially. Unknown and disabled models are denied. |
| Prompt and tool validation | Prompt size, application ID, model ID and tool-name format are validated before gateway use. |
| Budgets | PostgreSQL budgets cap request, input-token and output-token usage and reject exhausted applications. |
| Tool policy | Tools require an explicit per-application allow grant; ungranted tools receive HTTP 403. |
| Evaluations | Evaluation records persist prompt, expected result, actual result, status and score. |
| Audit | Gateway requests and evaluations write transactional audit records. |
| Verification | 23 unit tests and 5 PostgreSQL integration suites passed under Node.js 22. |
| Live deployment | GitHub run `46770490695` deployed revision `limestreet-staging--c7e56b3ebd4e5-r46770490695-1`; health passed and anonymous `/api/v1/ai/models` returned 401. |

### Marketplace foundation · 1 December 2026

| Check | Result |
|---|---|
| Seeded artifacts | `limestreet-ux`, `static-experience` and `business-notes` are seeded as approved version `1.0.0` artifacts with deterministic SHA-256 metadata digests. |
| Submission | Artifact IDs, kinds, names, descriptions, semantic versions and 64-character digests are validated. |
| Approval and revocation | Marketplace managers can approve or revoke artifacts. Revocation denies subsequent installation. |
| Grants | An approved artifact requires an explicit per-application grant before installation. |
| Audit | Submission, approval, revocation, grant, denial and install actions write marketplace audit rows. |
| Verification | 24 unit tests and 6 PostgreSQL integration suites passed under Node.js 22. |
| Live deployment | GitHub run `46772097688` deployed revision `limestreet-staging--c1134e40a8e90-r46772097688-1`; health passed and anonymous `/api/v1/marketplace/artifacts` returned 401. |

### External guest access foundation · 1 December 2026

| Check | Result |
|---|---|
| Scope | Invites accept only `catalogue:read` and `release:read` for one application. Workspace and mutation permissions are not granted. |
| Expiry | The default invite lifetime is 24 hours; explicit expiry must be future-dated. |
| Invitation secrecy | Random invite and session tokens are returned once; PostgreSQL stores SHA-256 hashes. |
| Redemption | A pending unexpired invite activates one guest and one short-lived bearer session. Replay of the invite is denied. |
| Revocation | Revocation marks the guest revoked, revokes sessions and records audit evidence. |
| Verification | 25 unit tests and 9 PostgreSQL integration suites passed under Node.js 22. |
| Live deployment | GitHub run `46773071414` deployed revision `limestreet-staging--c1f0aefe4a122-r46773071414-1`; health passed and anonymous external status was denied with HTTP 403. |

### Desktop Playwright evidence · 1 December 2026

Eight cases passed in desktop Chrome at 1440 × 900. The full testing row was also captured at 1440 × 1440 with the sidebar in icon-only mode. The Hub cases use synthetic API responses. The Business cases run the generated release over both direct and proxy-terminated HTTPS against the local OIDC provider fixture and isolated PostgreSQL schemas.

| Case | Verified behavior | Status | Saved screenshot |
|---|---|---|---|
| PW-01 | Public navigation and demo links without API requests, plus the ICO response | Passed | [Landing](evidence/playwright/2026-12-01/hub-landing.png) |
| PW-02 | Toggle stays at the bottom of the visible desktop sidebar in both modes, keyboard controls, workspace search, and catalogue filter | Passed | [Expanded](evidence/playwright/2026-12-01/hub-sidebar-expanded.png) · [Icon rail](evidence/playwright/2026-12-01/hub-sidebar-collapsed.png) · [Workspace search](evidence/playwright/2026-12-01/hub-workspace-search.png) |
| PW-03 | Compact toolbar and five case columns, status icons and filters, and case evidence in a dialog | Passed | [Dashboard](evidence/playwright/2026-12-01/hub-testing.png) · [Full row](evidence/playwright/2026-12-01/hub-testing-full-row.png) · [Case dialog](evidence/playwright/2026-12-01/hub-testing-case.png) |
| PW-04 | Service health and deployment revision | Passed | [Operations](evidence/playwright/2026-12-01/hub-operations.png) |
| PW-05 | Platform request path and independent app release path | Passed | [Architecture](evidence/playwright/2026-12-01/hub-architecture.png) |
| PW-06 | Packaged HTTPS startup, secure cookies, role checks, persistence after restart, and sign-out | Passed | [Reader](evidence/playwright/2026-12-01/business-https-reader.png) · [Editor](evidence/playwright/2026-12-01/business-https-editor.png) |
| PW-07 | Workspace sign-in and catalogue access, signed-in name in the top bar, and sign-out | Passed | [Workspace sign-in](evidence/playwright/2026-12-01/hub-sign-in.png) · [Signed-in top bar](evidence/playwright/2026-12-01/hub-signed-in-user.png) |
| PW-08 | Packaged Business app behind HTTPS ingress, secure cookies, role checks and restart | Passed | [Reader](evidence/playwright/2026-12-01/business-ingress-reader.png) · [Editor](evidence/playwright/2026-12-01/business-ingress-editor.png) |

The [Hub cases](../tests/browser/hub.spec.mjs) and [Business case](../tests/browser/business.spec.mjs) run with `npm run test:browser`. Each run saves and attaches screenshots to the local HTML report. Open it with `npx playwright show-report dist/playwright-report`. See the [setup instructions](../README.md#desktop-browser-evidence).
