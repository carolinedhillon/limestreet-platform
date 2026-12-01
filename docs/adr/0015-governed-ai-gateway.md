# ADR 0015 — Governed AI gateway

Accepted for the AI gateway foundation.

Runtime model access passes through the Control API. The gateway allowlists model IDs and providers, rejects disabled or unknown models, validates bounded prompts, and denies tools that are not explicitly allowed for the application.

Per-application budgets cap requests, input tokens and output tokens. Usage is updated transactionally with gateway audit records. The initial local model is deterministic and provider-neutral; no external model endpoint is contacted implicitly.

Evaluations store prompt, expected and actual results, status and score. Gateway changes require the `ai:manage` permission. Model use requires `ai:use`. Production provider credentials, external egress and live model deployment remain separate approval-gated additions.
