# ADR 0014 — Local agent trust

Accepted for the local-agent foundation.

Each local device enrols with a named Ed25519 public key. The control plane issues a one-time credential and stores only its SHA-256 hash. Activation requires the matching credential.

Devices record consent for each supported task type. Jobs remain pending until consent is granted. The control plane signs canonical job envelopes with a persistent Ed25519 production signing key. Devices verify that key before interpreting a task and never execute arbitrary shell commands.

Jobs are delivered only to active devices. Completion requires the device credential and a delivered state. Revocation deactivates the device and cancels pending work. Audits record enrolment, activation, consent, delivery, completion, failure and revocation.
