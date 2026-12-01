# ADR 0013 — Controlled execution

Accepted for the execution foundation slice.

The Control API accepts only versioned, typed task contracts. Tasks are stored in PostgreSQL with queued, leased, succeeded, failed and cancelled states. Workers use skip-locked queue leases with short expiry and may complete only a task they currently lease.

The first supported contract verifies a reference-release preview by HTTPS URL and exact SHA-256 digest. It cannot execute shell commands or arbitrary code. The worker process performs that bounded verification outside the browser and reports only typed result data.

Audit rows record submission, lease, success or failure. Publishers may submit and audit tasks. A dedicated `worker` role may lease and complete tasks. Worker identity is separate from browser sessions, and every task input remains a validated allowlist contract.
