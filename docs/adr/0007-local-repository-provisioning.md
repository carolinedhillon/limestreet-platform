# ADR 0007 — Local repository provisioning

The first provisioning slice creates a local Git repository from the static Experience template. The generator accepts an application ID, display name, and optional parent directory. The ID must match `^[a-z0-9][a-z0-9-]{0,62}$` and becomes the repository directory name. The display name is trimmed, must be a single line of text, and is limited to 120 characters by the manifest schema.

The generated `limestreet.yaml` uses `limestreet.io/v1alpha1` and kind `Application`. Its metadata carries the supplied ID and display name. Its profile is `experience`, its presentation is `standalone`, and requested capabilities are empty. The generator validates the serialized YAML against the platform schema, escapes the display name for HTML, and reserves a new directory before writing. Existing destinations produce a conflict and keep their contents.

The resulting repository contains its own package metadata, lockfile, source and build script. It builds with Node.js 22 from a working directory outside the platform checkout. Publish only `dist/` on the app origin. The manifest stays in the repository.

The local fixture initializes Git on `main` and requires no provider credentials. A future GitHub App adapter will apply the naming and manifest contract and integrate with the catalogue. The scope and credentials for that adapter belong at the provider boundary.
