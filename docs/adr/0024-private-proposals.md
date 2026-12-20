# Private proposals

The standalone Hub routes under /proposals use the Control API and a separate single-tenant Entra web client. The same browser session holds one identity at a time. Signing in to proposals replaces a Hub login and gives no catalogue permissions. The server validates the selected client during the OIDC callback and reads its roles claim. A Hub session cannot substitute for this sign-in.

The API filters the server-only proposals.yaml catalogue before returning metadata or reading a blob. Each entry must list every allowed role explicitly, including any client-wide and administrator roles. A matching role grants read access. Entra administrators manage assignments separately. Unknown and inaccessible detail paths both return 404. Responses use no-store. Local authentication always uses synthetic previews and never accesses private storage.

## Entra setup before sharing

1. Register a separate web application in the Hub issuer tenant. Use the same HTTPS origin and /api/v1/auth/callback redirect URI as the Hub. Require assignment in Enterprise applications.
2. Define app roles for users and groups. StandardLife.FDP.Reader reads just FDP, StandardLife.Reader covers the entries listing that client role, and Proposals.Admin covers entries listing the admin role.
3. Set PROPOSALS_CLIENT_ID and PROPOSALS_CLIENT_SECRET through the API deployment's secret configuration. Keep AUTH_MODE=oidc. No extra database tables are needed.
4. Set PROPOSALS_CONTAINER_URL to the private container URL https://ACCOUNT.blob.core.windows.net/CONTAINER with no SAS or trailing slash. Grant the API user-assigned identity selected by REFERENCE_IDENTITY_CLIENT_ID Storage Blob Data Contributor scoped to that container for publishing. Disable public access and enable blob versioning to retain previous publications. Keep confidential text out of Git and Angular assets.
5. Invite an external guest in Entra. Under Enterprise applications, select the proposals app and assign the FDP reader role directly or via an assigned security group. Share /proposals/standard-life/fdp only after testing with assigned and unassigned accounts.
6. Remove assignments or membership to revoke future sign-ins. Existing session grants can last up to one hour. Invalidate the affected server session for urgent revocation. Test sign-out, cross-client denial, Hub denial and blob privacy on the target HTTPS deployment before release.

## Discussion paper format

Private JSON may opt into the discussion-paper layout with `"format": "discussion"` and optional `title` and `subtitle` strings. Each section still requires `title` and `body`, and can include `decision`, `banner` and `footer` strings, a `layout` of `framework` or `metrics`, and `groups` containing `title` and an array of string `items`. The original summary-and-sections format remains supported. The document is delivered only after the existing access check; do not put private content in the catalogue, browser assets or Git. Local mode continues to use synthetic previews.

Proposal administrators can select a reviewed JSON file and confirm publication from the protected detail page. The API validates the content, enforces the administrator role and same-origin checks, and conditionally replaces the blob only if the version has not changed since the page loaded. Azure blob versioning retains earlier versions; each publication records a hash of the actor subject in blob metadata. The 64 KB limit applies to both uploads and stored documents. An administrator can open a known proposal with no published content; readers receive 404 until it is published. Local preview cannot publish and never writes to private storage. A failed or conflicting publication must be retried after resolving the error; a timeout may require reloading to confirm the current version.

## Reusable access dialog

Import ManageAccess from apps/hub/src/manage-access/manage-access.ts. Render ls-manage-access only when the resource API returns canManage. Pass endpoint (same-origin management API), resource (display title) and preview (whether invitations are simulated). The copied link uses the current page path.

For another proposal, add a unique viewerRole to its YAML entry and include that role in roles. Only Proposals.Admin can access the management endpoints. A proposal-specific viewer role must not appear on another entry. Client-wide, group and administrator grants remain read-only. Group membership is not expanded. Only direct user assignments are removable.

In OIDC mode the existing access-management identity and audit table are required. The server resolves the service principal from PROPOSALS_CLIENT_ID. Keep proposal permissions separate from the generic Hub application allowlist. Verify Graph directory search, invitation, assignment and removal permissions with a designated test account before rollout. Assign Proposals.Admin to an authorised operator in Entra and sign in again to refresh claims. New guest invitations redirect to the protected proposal. Existing accounts receive no email. Copy the protected link to share separately.

Local mode keeps sample assignments in memory until the API restarts. It never writes to Graph. The automated management tests use an isolated Graph fixture.
