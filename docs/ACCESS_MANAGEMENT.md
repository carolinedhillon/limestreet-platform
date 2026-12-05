# Access management guide

Limestreet does not keep its own list of users. Each application has a Microsoft Entra ID app registration with **app roles**. When a person signs in, the app reads their roles from the ID token. To give someone access, you assign them a role on that application. You can do this in two places:

- **The Hub:** the **People & access** page. Publishers only. Requires the one-off Azure setup in Part 1.
- **The Entra admin center:** always available. See Part 2.

Role changes apply the next time the person signs in. Hub sessions last at most one hour.

## Roles

| Application (Enterprise application name) | Role value | Allows |
|---|---|---|
| Hub — **Lime Street Staging** | `reader` | View the catalogue |
| | `registrar` | View and register applications |
| | `publisher` | Everything: releases, connectors, agents, AI, marketplace, guest access and **People & access** |
| Business app — e.g. **Limestreet Business Notes Staging** | `business_reader` | View notes |
| | `business_editor` | View and create notes |

Roles can be combined. A person with no role can sign in but is refused (HTTP 403).

---

## Part 1 — One-off setup so the Hub can manage access

You need the Azure CLI signed in (`az login`) as someone who can:

- create resources in `rg-limestreet-staging-uks`
- grant Microsoft Graph application permissions. This needs the **Privileged Role Administrator** or **Global Administrator** role.

### 1. Create a dedicated managed identity and attach it to the Hub only

Do **not** reuse `id-limestreet-staging-ukw`. Business Notes shares that identity, and the permissions below are tenant-wide.

```sh
RG=rg-limestreet-staging-uks
APP=limestreet-staging
IDENTITY=id-limestreet-access-ukw
LOCATION=$(az containerapp show -g $RG -n $APP --query location -o tsv)

az identity create -g $RG -n $IDENTITY -l "$LOCATION"
IDENTITY_ID=$(az identity show -g $RG -n $IDENTITY --query id -o tsv)
IDENTITY_CLIENT_ID=$(az identity show -g $RG -n $IDENTITY --query clientId -o tsv)
IDENTITY_PRINCIPAL_ID=$(az identity show -g $RG -n $IDENTITY --query principalId -o tsv)

az containerapp identity assign -g $RG -n $APP --user-assigned "$IDENTITY_ID"
```

In the portal you can do the same through **Managed Identities → Create**, then **Container App `limestreet-staging` → Identity → User assigned → Add**.

### 2. Grant Microsoft Graph application permissions to the identity

The portal has no screen for granting Graph permissions to a managed identity, so use the CLI:

```sh
GRAPH_APP_ID=00000003-0000-0000-c000-000000000000
GRAPH_SP=$(az ad sp show --id $GRAPH_APP_ID --query id -o tsv)

# Drop User.Invite.All if the Hub should not invite external guests.
for PERMISSION in AppRoleAssignment.ReadWrite.All Application.Read.All User.Read.All User.Invite.All; do
  ROLE_ID=$(az ad sp show --id $GRAPH_APP_ID --query "appRoles[?value=='$PERMISSION'].id | [0]" -o tsv)
  az rest --method POST \
    --uri "https://graph.microsoft.com/v1.0/servicePrincipals/$GRAPH_SP/appRoleAssignedTo" \
    --body "{\"principalId\":\"$IDENTITY_PRINCIPAL_ID\",\"resourceId\":\"$GRAPH_SP\",\"appRoleId\":\"$ROLE_ID\"}"
done
```

| Permission | Why |
|---|---|
| `AppRoleAssignment.ReadWrite.All` | Add and remove role assignments |
| `Application.Read.All` | Read each app's role definitions |
| `User.Read.All` | Find people by email and show their addresses |
| `User.Invite.All` (optional) | Invite people from outside the organisation as guests |

To check the result, go to **Entra admin center → Enterprise applications** and set the filter **Application type = Managed Identities**. Open `id-limestreet-access-ukw` and go to **Permissions**. All four permissions should show as granted for the tenant.

> **Security note:** `AppRoleAssignment.ReadWrite.All` lets the identity assign *any* app role in the tenant. The Control API only changes the apps listed in `ACCESS_APPS`, and only publishers can use it. Keep the publisher role to a small group, and review **Entra → Audit logs** regularly. Entra records each change, attributed to `id-limestreet-access-ukw`.

### 3. Choose which applications the Hub can manage

Collect the **Object ID** of each application from **Entra admin center → Enterprise applications → (app) → Overview**. Use the Object ID, not the Application (client) ID.

```sh
HUB_SP=$(az ad sp list --display-name "Lime Street Staging" --query "[0].id" -o tsv)
NOTES_SP=$(az ad sp list --display-name "Limestreet Business Notes Staging" --query "[0].id" -o tsv)
echo "$HUB_SP,$NOTES_SP"
```

### 4. Configure the Control API

```sh
az containerapp update -g $RG -n $APP \
  --set-env-vars ACCESS_IDENTITY_CLIENT_ID=$IDENTITY_CLIENT_ID "ACCESS_APPS=$HUB_SP,$NOTES_SP"
```

This creates a new revision. On start, the launcher applies the `012_access_audit.sql` migration. If your deployment pipeline sets environment variables explicitly, add these two variables there as well, otherwise the next deployment drops them. To add another application later, append its Object ID to `ACCESS_APPS`.

### 5. Sign in again and check

1. Sign out of the Hub and sign in again. Publishers only receive the new `access:manage` permission at sign-in.
2. Open **Platform → People & access** (`/access`).
3. You should see each configured application with its current assignments.

## Using the Hub page

**Add a person**

1. Enter their email, choose the application and tick one or more roles.
2. Select **Add access**. Roles they already hold are skipped.
3. If the email isn't in your directory, the Hub offers **Invite and add**. Microsoft emails them an invitation, and the roles take effect once they accept.

**Remove access:** select the remove icon on a row, then confirm. You cannot remove your own access from the Hub; ask another publisher or use the portal.

**Recent changes** lists the last 20 changes made from the Hub, including who made them. They are stored in the `access_audit` table.

---

## Part 2 — Managing access directly in the Azure portal

All of these steps are in the **Microsoft Entra admin center** (entra.microsoft.com), or in **Azure portal → Microsoft Entra ID**. You need the **Application Administrator** or **Cloud Application Administrator** role, or to be an owner of the application.

### Give a person access

1. Go to **Enterprise applications** and open the application, e.g. **Lime Street Staging**.
2. Select **Users and groups → Add user/group**.
3. Under **Users**, select **None Selected**, then search for and pick the person.
4. Under **Select a role**, pick the role, e.g. `publisher`.
5. Select **Assign**. Repeat for each extra role.

### Invite someone from outside your organisation

1. Go to **Users → All users → New user → Invite external user**.
2. Enter their email and select **Invite**.
3. Assign them a role on the application as above. They get access after accepting the email invitation.

### Change or remove access

Open **Enterprise applications → (app) → Users and groups**. Tick the row and select **Remove**. To change a role, add the new role first, then remove the old one.

### Use groups instead of individuals (Entra ID P1 or P2)

Create a security group, e.g. `Limestreet Publishers`, and assign the role to the group. People then gain or lose access when they join or leave the group.

### Optional: block sign-in for anyone without a role

Go to **Enterprise applications → (app) → Properties**, set **Assignment required?** to **Yes**, then **Save**. People without a role can no longer sign in at all, instead of signing in and being refused. Both apps are currently set to **No**.

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| **People & access** is missing from the sidebar | You need the `publisher` role. Sign out and back in after it is assigned. |
| "Access management is not configured in this environment" | Set `ACCESS_IDENTITY_CLIENT_ID` and `ACCESS_APPS` (Part 1, step 4). |
| "Microsoft Graph refused the request" | Check the identity's permissions (Part 1, step 2). Managed identity tokens are cached for up to 24 hours, so restart the revision after granting permissions. |
| "Grant User.Invite.All…" | Grant `User.Invite.All`, or invite the person in the portal and add them again in the Hub. |
| "A configured application was not found in Entra" | An `ACCESS_APPS` entry is wrong. Use the Enterprise application **Object ID**. |
| The person still has no access after being added | They must sign out and back in. Guests must accept the invitation first. |
