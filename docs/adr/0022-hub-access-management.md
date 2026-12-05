# ADR 0022 — Hub access management through Microsoft Entra ID

Accepted for staging.

Microsoft Entra ID remains the only source of truth for who can use Limestreet applications. Apps read roles from the ID token, as described in ADR 0003 and ADR 0011. The Hub **People & access** page lets publishers view, add and remove those Entra app role assignments without the Entra admin center. Limestreet does not keep its own copy of who has access.

The Control API calls Microsoft Graph with a **dedicated user-assigned managed identity** (`ACCESS_IDENTITY_CLIENT_ID`). That identity is attached only to the platform Container App. It is not shared with Business apps or with the release storage identity. It holds the application permissions `AppRoleAssignment.ReadWrite.All`, `Application.Read.All` and `User.Read.All`. `User.Invite.All` is optional and enables guest invitations. No client secret is stored.

`AppRoleAssignment.ReadWrite.All` is tenant-wide. Anyone who controls the identity could grant any app role, including Graph permissions. The Control API therefore narrows what it does:

- Only the service principal object IDs listed in `ACCESS_APPS` can be read or changed. All other targets are rejected before calling Graph.
- Only roles that the app defines for users can be assigned. People are found by exact email address. Ambiguous matches are refused.
- Only sessions with the new `access:manage` permission can use the API. That permission comes with the `publisher` role. Mutations go through the existing origin check.
- A publisher cannot remove their own assignments from the Hub, which avoids accidental lock-out.
- Every invitation, assignment and removal is written to `access_audit` with the actor's OIDC subject and name. Entra's own audit log also records each change, attributed to the managed identity.

People who are not in the directory can be invited as Entra B2B guests. Graph sends the Microsoft invitation email. Role assignment is retried briefly while the new guest replicates. This is separate from the Limestreet bearer-token guest access in ADR 0017.

Local development mode disables the feature. The Entra admin center remains a supported way to manage the same assignments. See the [access management guide](../ACCESS_MANAGEMENT.md).
