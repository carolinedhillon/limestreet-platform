# ADR 0002 — PostgreSQL application registry

Accepted for Sprint 1. This supersedes the in-memory registry decision in ADR 0001.

The Control API owns the application catalogue in PostgreSQL and uses the standard PostgreSQL driver with a connection pool. The Hub continues to call the versioned HTTP API with the existing ID, name and profile fields. The database enforces unique application IDs, and concurrent registrations for the same ID produce one creation and one conflict.

Apply numbered SQL migrations explicitly before starting or upgrading the API. The migration runner records applied filenames in the same transaction as the schema changes and uses a transaction-scoped advisory lock to serialize concurrent runs. Keep applied files immutable and add a new numbered file for each schema change. The sample record is an explicit, repeatable development seed.

The API and database use loopback bindings in the local setup. The API accepts standard PostgreSQL connection settings and does not require a cloud-specific service. Independently deployed applications interact with platform APIs through approved integration paths and do not share the registry database.
