# ADR 0016 — Approved marketplace

Accepted for the marketplace foundation.

Marketplace entries are typed skills or templates with semantic versions and immutable SHA-256 metadata digests. Submission creates a pending artifact. Only marketplace managers can approve or revoke it.

Applications receive explicit marketplace grants. Installation is denied for revoked, unapproved or ungranted artifacts. The platform records submission, approval, revocation, grant, denial and install events.

This foundation does not fetch or execute artifact packages. Live distribution, package storage, signature verification and marketplace package signatures are separate deployment-gated additions.
