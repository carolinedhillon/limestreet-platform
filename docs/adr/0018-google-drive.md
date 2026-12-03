# ADR 0018 — Browser-scoped Google Drive connection

The Hub configures Google OAuth and displays file metadata through the Control API. The Drive controller applies the workspace read grant and delegates to server-side connection management and a reusable Google Drive API client. The Google authorization code flow uses one-time state, PKCE and the Drive metadata read-only scope.

The API keeps OAuth client credentials and tokens in process memory, keyed by an opaque HttpOnly browser cookie. OIDC workspaces also bind the connection to the Hub session. This supports refreshes and navigation within the same browser. It requires reconnecting after an API restart or after the browser connection expires, and assumes one API instance. Disconnect clears the Hub connection. Google Account settings manage the underlying Google grant.

The OAuth callback uses the same origin as the Hub. Local development accepts the documented localhost and IPv4 loopback Hub origins. OIDC workspaces use their configured Hub origin. See the [Google OAuth web server flow](https://developers.google.com/identity/protocols/oauth2/web-server).

The Hub serves the public index at `/articles` and individual pages at `/articles/<slug>`. The Control API resolves each slug against the `GOOGLE_DRIVE_ARTICLES` catalogue and reads its YAML using the server-configured service account key. The API parses YAML with aliases disabled and serves the result without caching. The Hub renders YAML values as text. Adding a file to the catalogue makes its content readable to Hub visitors without a workspace session.
