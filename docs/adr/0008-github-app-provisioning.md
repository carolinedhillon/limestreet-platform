# ADR 0008 — GitHub App provisioning adapter

The operator command reuses the standalone Experience renderer. A deployment supplies one configured GitHub destination organization and one approved template. The command signs a short-lived App JWT, exchanges it for an installation token, and sends that token only to the GitHub API. Catalogue calls use the loopback Control API. The private key remains outside the platform and the browser.

Keep one operation journal per destination repository. The journal binds the template, application name, catalogue origin and a random marker before the GitHub mutation. A retry only reuses a private repository on the expected branch with the saved marker. The command rejects an unrelated or changed repository identity and leaves conflicts for the operator.

The adapter retries a missing or conflicted main branch for a bounded period while GitHub copies the template. It compares the generated repository's application-specific files to the expected template at a single commit. It initializes them in one commit with a non-forced branch update. If the application files already match, the retry skips the update. After initialization, it registers the application and repository URL through the existing catalogue permission boundary. A duplicate catalogue record is accepted only when its ID, name, profile, and repository URL all match.

This slice keeps the operation journal on the operator machine and registers with the local Control API. Shared and multi-operator use will need a service-managed operation store and explicit provisioning authorization. The local fixture and the scoped live rehearsal both exercised the provider contract.
