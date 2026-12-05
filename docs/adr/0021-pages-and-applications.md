# ADR 0021 — Pages and Applications

Teams build two kinds of things on Limestreet.

A **Page** lives inside the Hub. It is a folder under `apps/hub/src/pages/`, one entry in the page registry, and a top-level route such as `/articles`. The router loads it lazily, so each Page ships as its own bundle. A Page has no repository, provisioning or deployment of its own. It changes through Hub code review and releases with the Hub. A Page may call Control API endpoints, which enforce the same session permissions as the rest of the Hub. Pages may use Hub services and shared components but must not import another Page.

An **Application** has its own private repository, team access, CI workflow, sign-in registration, origin and deployment. It is registered in the catalogue and described by `limestreet.yaml`. Every Application has a Node.js server, its own PostgreSQL database and Reader and Editor roles, and deploys to its own Container App. A static site with no server is a Page, or is built outside the catalogue.

Choose an Application when the work needs its own data store, its own server code, its own release cycle, or a separate trust boundary. Otherwise build a Page. A Page that outgrows the Hub moves into a new Application repository, and its route redirects to the Application.

## What this replaces

This supersedes the Experience, Business and Intelligent profiles. Experience becomes a Page. Business becomes an Application. Intelligent was never a template. AI, server scripts and local execution are requested capabilities that need central grants, whichever kind of Application asks for them.

The registry migration maps `experience` to `kind = 'page'` and `business` and `intelligent` to `kind = 'application'`. `backend` stays in step with `kind`. The Control API still accepts a legacy `profile` field from older shared catalogues and maps it the same way. Instances that share a catalogue should be upgraded together, because older instances reject records without `profile`.

Internal names already used by deployed apps stay unchanged: the `templates/static-experience` and `templates/business` folders, the `business_app` database user, and the `business_reader` and `business_editor` roles.

## Amendment: the catalogue names both kinds

The catalogue lists Pages and Applications and uses those words in the UI, not "backend". Migration 013 adds `kind` to the registry and keeps `backend` as the Application flag. A Page is created with `node scripts/setup-page.mjs <id> "<name>"`, which adds a placeholder route under `apps/hub/src/pages/<id>/` and its entry in the page registry.
