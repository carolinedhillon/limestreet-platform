# ADR 0017 — External guest access

Accepted for the external guest foundation.

External access uses a separate guest token and session namespace. An authorized publisher creates a scoped invitation for one application. The invite is a random bearer token; PostgreSQL stores only its SHA-256 hash.

Invites expire within 24 hours by default or at an explicit earlier time. Redemption creates an active guest session bound to the invited application and scopes. The session cannot inherit Hub, catalogue, release, agent or AI permissions.

Guest sessions use bearer tokens with stored hashes and expiry checks. Revocation disables both the guest and all of its sessions. Redemption, access and revocation events are audited. External data mutation remains unsupported.
