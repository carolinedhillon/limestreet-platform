# ADR 0010 — Business app template

The local provisioning command accepts `--profile business` and generates an independently buildable repository. Its v1alpha1 manifest declares the Business profile, standalone presentation, and no requested platform capabilities. Experience remains the default local profile and the GitHub App command continues to provision Experience repositories.

The Business template runs a loopback Node.js server with a browser UI and same-origin API. Its PostgreSQL database and migrations belong to the app. The Compose service uses its own volume and a configurable loopback port. An operator supplies the database connection string locally. PostgreSQL persists notes while the application process restarts.

The Studio workspace builds the browser assets, applies the initial database migration, and starts the local app. The runtime serves only the known browser assets and API routes. It validates note length and request origin and returns a bounded recent list. Browser code renders note bodies as text. The Business app supports OIDC and application roles in its local runtime. See [ADR 0011](0011-business-oidc-roles.md). The generated app can also package its runtime for standalone HTTPS. The target hosting and production storage settings are deployment decisions.
