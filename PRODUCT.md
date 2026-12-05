# Limestreet Platform

<!-- impeccable:product-schema 1 -->

## Platform

web

The Hub is a desktop-first web workspace. Prioritise desktop layouts and desktop verification for design reviews.
This root product record describes the Hub and public Limestreet surface; it does not describe the Control API application. The Control API has a child product record at `apps/control-api/PRODUCT.md`.

## Users

Limestreet serves enterprise teams that build and operate internal applications. Developers register applications and verify previews. Reviewers consult delivery milestones and test evidence. Publishers review the live version and manage releases. Operators check the health of their firm's installation and configure workspace connections.

These roles are inferred from the existing Hub and its documented workflows. The public landing page addresses prospective enterprise buyers evaluating Limestreet. The relative frequency of each role's tasks is open.

## Product purpose

Give each firm a workspace to register, review, release, and operate its applications. Applications can build and deploy independently. Each firm controls its own installation, source, data, and credentials.

## Positioning

A self-owned, independently deployable workspace whose applications, source, data and credentials remain controlled by each firm.

## Operating context

Limestreet runs in desktop-first local and shared deployments. Teams register and independently deploy applications, evaluate staged previews, review live release evidence and operate a per-firm installation. Shared deployments use OIDC and explicit permissions.

## Capabilities and constraints

- Applications can build and deploy independently.
- Each firm controls its own installation, source, data and credentials.
- Local development access is limited to loopback.
- Shared deployments use OIDC and enforce permissions server-side.
- Service account keys are used by the Control API and are excluded from product examples and design fixtures.

## Key workflows

- Find an application or workspace page through the catalogue, sidebar, or centred header search.
- Review delivery milestones, test results, and release evidence. Check which version is live before publishing a change.
- Check platform health in Operations and use Architecture to understand how services and independently deployed applications fit together.
- Open Drive from the sidebar to configure the local Google Drive connection. Set the base folder, validate the service account key and folder access, then save the connection.

## Design commitments

- Write **Limestreet** as one word. Keep the yellow three-hexagon logo, white page backgrounds, a navy top bar in the signed-in workspace, outlined Material icons, and accessible controls.
- The public landing page is a separate persuasion surface with its own look within the same brand: a white bar, a single Sign in icon button, and a diagram of the shared platforms (cloud, data, Oracle Fusion). It presents AI capabilities as coming next and makes no claims beyond what the platform implements or plans.
- Keep the workspace compact, quiet and consistent: one clear primary action, small type (workspace text stays at or below 22px), flat structure divided by thin lines, labelled primary buttons, and no decorative heading icons.
- Use compact page titles followed by one sentence that explains the page's purpose. Keep the signed-in workspace navigation in the sidebar and centre search in the header.
- Keep settings focused on the task. The local Drive page opens directly to connection settings and shows validation feedback beside its actions.
- Make statuses legible in text and keep keyboard focus visible. Distinguish loading, success, and error feedback.

## Brand commitments

- Write the product name as **Limestreet**.
- Preserve the compact, quiet, minimal desktop workspace voice of a corporate application.

## Constraints

Local development access is limited to loopback. Shared deployments use OIDC and enforce permissions server-side. Service account keys are used by the Control API and are excluded from product examples and design fixtures.

## Evidence

The current Hub, the setup instructions in [README.md](README.md), and the boundaries in [ARCHITECTURE.md](ARCHITECTURE.md) describe the implemented experience. The [Limestreet UX skill](.agents/skills/limestreet-ux/SKILL.md) records the established interface conventions.

## Evidence on hand

- The current Hub and its local setup instructions.
- Architecture and build-plan documentation for the implemented platform boundaries.
- Live application, preview, release, identity, connector and execution evidence documented in [BUILD_PLAN.md](BUILD_PLAN.md).
- No separate public testimonial, benchmark or customer evidence is recorded.

## Product principles

- Firms control their own source, data and credentials.
- Independent applications build and deploy independently.
- Release decisions are grounded in previews, tests and live evidence.
- Access, permissions and connector capabilities are explicit.
- The platform is developed in small, independently buildable vertical slices.
