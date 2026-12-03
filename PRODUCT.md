# Limestreet Platform

## Platform

web

The Hub is a desktop-first web workspace. Prioritise desktop layouts and desktop verification for design reviews.

## Users

Limestreet serves enterprise teams that build and operate internal applications. Developers register applications and verify previews. Reviewers consult delivery milestones and test evidence. Publishers review the live version and manage releases. Operators check the health of their firm's installation and configure workspace connections.

These roles are inferred from the existing Hub and its documented workflows. The primary audience for the public landing page and the relative frequency of each role's tasks are open.

## Product purpose

Give each firm a workspace to register, review, release, and operate its applications. Applications can build and deploy independently. Each firm controls its own installation, source, data, and credentials.

## Key workflows

- Find an application or workspace page through the catalogue, sidebar, or centred header search.
- Review delivery milestones, test results, and release evidence. Check which version is live before publishing a change.
- Check platform health in Operations and use Architecture to understand how services and independently deployed applications fit together.
- Open Drive from the sidebar to configure the local Google Drive connection. Set the base folder, validate the service account key and folder access, then save the connection.

## Design commitments

- Write **Limestreet** as one word. Follow the existing Limestreet UX guidance for the logo, warm neutral surfaces, navy navigation, outlined icons, and accessible controls.
- Use compact page titles followed by one sentence that explains the page's purpose. Keep the signed-in workspace navigation in the sidebar and centre search in the header.
- Keep settings focused on the task. The local Drive page opens directly to connection settings and shows validation feedback beside its actions.
- Make statuses legible in text and keep keyboard focus visible. Distinguish loading, success, and error feedback.

## Constraints

Local development access is limited to loopback. Shared deployments use OIDC and enforce permissions server-side. Service account keys are used by the Control API and are excluded from product examples and design fixtures.

## Evidence

The current Hub, the setup instructions in [README.md](README.md), and the boundaries in [ARCHITECTURE.md](ARCHITECTURE.md) describe the implemented experience. The [Limestreet UX skill](.agents/skills/limestreet-ux/SKILL.md) records the established interface conventions.
