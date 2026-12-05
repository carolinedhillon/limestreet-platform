# Limestreet Control API

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The API serves the signed-in Limestreet Hub, local operators and authorised platform roles. Public endpoints include health, session status and public articles.

## Product Purpose

Provide the control plane for catalogue data, identity and permissions, releases, operations, connectors, execution, local agents, AI gateway, marketplace, external access and client assets.

## Operating Context

The service runs on loopback in local development and behind shared OIDC deployment in hosted environments. It uses PostgreSQL-backed state and a loopback-only server in local mode.

## Capabilities and Constraints

- Enforce route access and explicit permissions.
- Keep application code and control-plane storage separate.
- Use server-side configuration for OIDC, storage, Google Drive and other connectors.
- Reject unauthorised or malformed inputs before mutation.
- Public endpoints must remain explicitly marked as public.

## Evidence on Hand

- The NestJS application module and controllers in `apps/control-api/src/main.ts`.
- Architecture and build-plan documentation in the repository.
- Build, unit and integration test suites in `tests/`.
