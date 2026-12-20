# Automated Hub test suites

Run `npm run test:suites` from the platform root with Node 22 and Playwright Chromium installed. Open /tests in the Hub and select a suite. Refresh results reloads the latest completed report without executing code on the server. The existing /testing page contains the historical Sprint 1 cases.

## Add a suite

1. Add tests/suites/<slug>.spec.mjs using a lowercase URL slug. Group cases with test.describe. Set steps and expected annotations on each test and attach actual as text and optionally evidence as PNG bytes. Use synthetic data only. Failure messages and images become part of the report.
2. Add the slug, title and scope to the suites array in apps/hub/src/pages/tests/tests.ts. The same viewer and guarded API handle /tests/<slug>.
3. Run the full suite command. Check expanded results and a narrow viewport. A filtered Playwright run using this configuration replaces the report for the selected suite with only the selected cases.

Reports are generated in apps/control-api/dist/test-reports, outside public Hub assets. The API requires access:manage. CI runs the suite before packaging, retains synthetic reports as workflow artifacts for 14 days and blocks packaging on failure. The deployed viewer shows the report included in its build. Failed candidate builds are visible in Actions, not on the previously deployed site.

The proposal harness runs the built Angular app against the Nest guard and controllers on loopback. It substitutes sessions, catalogue fixtures and document storage. Role removal models a new session. It does not validate real Entra redirects, token issuance, Azure storage permissions or live session revocation.
