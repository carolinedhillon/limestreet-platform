# ADR 0012 — Connector credentials

Accepted for the connector foundation slice.

The Control API exposes versioned connector contracts, not secret values. A contract declares its credential type, approved scopes and whether a runtime secret reference is required. GitHub repository credentials use an environment secret reference. Azure Storage uses a managed identity and no secret reference.

PostgreSQL stores per-application grant records for the contract, approved scopes, optional secret reference and optional expiry. Application code receives only the scoped grant contract. Browser and API responses must not contain credential values.

Publishers may create, replace or revoke grants. Catalogue readers may list grants. Registrars and readers receive no connector-management permission. GitHub and Azure grants remain independent from platform credentials and are not activated merely by catalogue registration.
