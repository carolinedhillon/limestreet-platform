export type TestStatus = 'Passed' | 'Failed' | 'Pending' | 'Blocked';

export type TestCase = {
  id: string;
  title: string;
  environment: string;
  status: TestStatus;
  result: string;
  evidence: string;
};

export const testStatuses: readonly TestStatus[] = ['Passed', 'Failed', 'Pending', 'Blocked'];
export const testStatusIcons: Record<TestStatus, string> = {
  Passed: 'check',
  Failed: 'close',
  Pending: 'schedule',
  Blocked: 'remove_circle_outline',
};

const repository = 'https://github.com/limestreet-platform/platform';
const notes = repository + '/blob/sprint-1/foundation/docs/TESTING_DASHBOARD.md';
const ci = repository + '/actions/runs/46531312562';
const identity = notes + '#identity-and-access-ls-005';
const staging = notes + '#azure-staging--30-november-2026';
const releases = notes + '#hub-progress-and-reference-release-controls--30-november-2026';
const publisher = notes + '#landing-page-and-hub-publishing-controls--30-november-2026';
const delivery = notes + '#azure-cicd--30-november-2026';

const operations = notes + '#executive-plan-and-operations--1-december-2026';

export const testSnapshot = {
  date: '2026-12-01',
  notes,
  cases: [
    {
      id: 'BUILD-01',
      title: 'Install locked dependencies',
      environment: 'GitHub Actions',
      status: 'Passed',
      result: 'Clean npm ci completed on Node.js 22.',
      evidence: ci,
    },
    {
      id: 'BUILD-02',
      title: 'Build the Angular Hub',
      environment: 'GitHub Actions',
      status: 'Passed',
      result: 'The Angular production bundle compiled.',
      evidence: ci,
    },
    {
      id: 'BUILD-03',
      title: 'Build the NestJS Control API',
      environment: 'GitHub Actions',
      status: 'Passed',
      result: 'The NestJS TypeScript build completed.',
      evidence: ci,
    },
    {
      id: 'BUILD-04',
      title: 'Check dependency audit and staging package',
      environment: 'GitHub Actions',
      status: 'Passed',
      result: 'The high-severity audit gate passed and the downloaded staging ZIP passed its integrity check.',
      evidence: delivery,
    },
    {
      id: 'REG-01',
      title: 'Run migrations and seed data repeatedly',
      environment: 'PostgreSQL 17 integration',
      status: 'Passed',
      result: 'Concurrent migration runs succeeded and repeated seeding produced one sample record.',
      evidence: ci,
    },
    {
      id: 'REG-02',
      title: 'Register an application and handle duplicate IDs',
      environment: 'PostgreSQL 17 integration',
      status: 'Passed',
      result: 'Concurrent registrations returned HTTP 201 and 409. The record survived an API restart.',
      evidence: ci,
    },
    {
      id: 'REG-03',
      title: 'Validate registration input',
      environment: 'GitHub Actions',
      status: 'Passed',
      result: 'Valid input was normalized. Invalid names, IDs, profiles and bodies were rejected.',
      evidence: ci,
    },
    {
      id: 'HUB-01',
      title: 'Search and filter the catalogue',
      environment: 'Local Chrome',
      status: 'Passed',
      result: 'Case-insensitive search, profile filters and the empty state worked at mobile width.',
      evidence: notes + '#hub-catalogue-and-static-reference-release--30-november-2026',
    },
    {
      id: 'HUB-02',
      title: 'Open the landing page',
      environment: 'Azure staging',
      status: 'Passed',
      result: 'Chrome checked the deployed landing page at 1,440 px and 320 px.',
      evidence: publisher,
    },
    {
      id: 'AUTH-01',
      title: 'Deny anonymous catalogue access',
      environment: 'Azure staging',
      status: 'Passed',
      result: 'Anonymous listing and registration both returned HTTP 401.',
      evidence: staging,
    },
    {
      id: 'AUTH-02',
      title: 'Sign in with Microsoft Entra',
      environment: 'Azure staging',
      status: 'Passed',
      result: 'Interactive sign-in was confirmed on staging.',
      evidence: staging,
    },
    {
      id: 'AUTH-03',
      title: 'Enforce catalogue roles and session checks',
      environment: 'Local OIDC integration',
      status: 'Passed',
      result: 'The role matrix, token validation, session rotation and sign-out passed.',
      evidence: identity,
    },
    {
      id: 'AUTH-04',
      title: 'Verify reader-only access with Entra',
      environment: 'Azure staging',
      status: 'Pending',
      result: 'The interactive staging role check is awaiting execution.',
      evidence: staging,
    },
    {
      id: 'AUTH-05',
      title: 'Verify denial for an ungranted Entra account',
      environment: 'Azure staging',
      status: 'Pending',
      result: 'The interactive staging role check is awaiting execution.',
      evidence: staging,
    },
    {
      id: 'REL-01',
      title: 'Validate the standalone app manifest',
      environment: 'GitHub Actions',
      status: 'Passed',
      result: 'The Discussion Studio manifest passed schema validation. Invalid fields and duplicate YAML keys were rejected.',
      evidence: ci,
    },
    {
      id: 'REL-02',
      title: 'Package and verify a standalone preview',
      environment: 'GitHub Actions',
      status: 'Passed',
      result: 'Artifact tests verified the source commit, page digest and overwrite protection.',
      evidence: ci,
    },
    {
      id: 'REL-03',
      title: 'Promote and roll back a standalone release',
      environment: 'Azure static hosting',
      status: 'Passed',
      result: 'Operator promotion and rollback succeeded. Chrome opened the expected release at the stable URL.',
      evidence: releases,
    },
    {
      id: 'REL-04',
      title: 'Enforce publisher permissions and validate release changes',
      environment: 'Local OIDC integration',
      status: 'Passed',
      result: 'Only publishers could promote and roll back. The API rejected cross-origin, stale and altered releases.',
      evidence: publisher,
    },
    {
      id: 'REL-05',
      title: 'Promote and roll back through the live Hub',
      environment: 'Azure staging',
      status: 'Blocked',
      result: 'The Hub managed identity needs the container-scoped release storage role.',
      evidence: publisher,
    },
    {
      id: 'CD-01',
      title: 'Deploy the Hub through GitHub Actions',
      environment: 'Azure staging',
      status: 'Blocked',
      result: 'The deployment job was skipped pending the federated CI identity and scoped Azure roles.',
      evidence: delivery,
    },
    {
      id: 'HUB-03',
      title: 'Read the executive plan and expand milestones',
      environment: 'Local Chrome',
      status: 'Passed',
      result: 'The executive summary, release gates and milestone steps loaded at desktop and mobile widths.',
      evidence: operations,
    },
    {
      id: 'OPS-01',
      title: 'Check service health and recover from an outage',
      environment: 'Local Chrome and PostgreSQL integration',
      status: 'Passed',
      result: 'The cockpit distinguished API availability from a registry failure and refreshed after recovery.',
      evidence: operations,
    },
    {
      id: 'OPS-02',
      title: 'Limit dependency and deployment details by role',
      environment: 'Local OIDC integration',
      status: 'Passed',
      result: 'Anonymous and ungranted sessions were denied. A reader returned to Operations after sign-in and could view the release pointer.',
      evidence: operations,
    },
    {
      id: 'OPS-03',
      title: 'Trace an extracted release to its source',
      environment: 'Local HTTPS, OIDC fixture, PostgreSQL and desktop Chrome',
      status: 'Passed',
      result: 'The clean aea9d20 archive started and restarted with a healthy registry. Operations showed the archive commit and revision, retained the deployment time and reported the new API start time.',
      evidence: notes + '#packaged-platform-rehearsal--1-december-2026',
    },
    {
      id: 'REL-06',
      title: 'Follow the standalone app through promotion and rollback',
      environment: 'Local Chrome and publisher integration',
      status: 'Passed',
      result: 'Chrome followed the stable URL to the verified preview and back to the baseline. The publisher suite confirmed release history.',
      evidence: notes + '#local-discussion-studio-release-rehearsal--1-december-2026',
    },
    {
      id: 'PROV-01',
      title: 'Generate and build a standalone app repository',
      environment: 'Local Git, offline npm and Chrome',
      status: 'Passed',
      result: 'The generated repository produced a valid manifest and built offline. Chrome loaded it on a separate origin. Invalid inputs and duplicate destinations were rejected.',
      evidence: notes + '#local-repository-provisioning--1-december-2026',
    },
    {
      id: 'PROV-02',
      title: 'Recover private repository provisioning and catalogue registration',
      environment: 'Local GitHub App fixture and PostgreSQL integration',
      status: 'Passed',
      result: 'The adapter recovered from a lost creation response and a catalogue outage. PostgreSQL retained repository links across restart.',
      evidence: notes + '#github-app-provisioning-fixture--1-december-2026',
    },
    {
      id: 'PROV-03',
      title: 'Provision a private repository with a live GitHub App',
      environment: 'Designated GitHub test organization',
      status: 'Passed',
      result: 'The scoped App generated one private repository. Its cloned app built offline and the repository was registered in the local catalogue.',
      evidence: notes + '#live-github-app-rehearsal--1-december-2026',
    },
    {
      id: 'STUDIO-01',
      title: 'Generate an Experience Studio workspace and build offline',
      environment: 'Local Git, Node.js and GitHub App fixture',
      status: 'Passed',
      result: 'The generated workspace tasks installed and built the app independently. The GitHub fixture added missing Studio files and refused to overwrite custom instructions.',
      evidence: notes + '#experience-studio-workspace--1-december-2026',
    },
    {
      id: 'BUS-01',
      title: 'Generate and run a full-stack Business app locally',
      environment: 'Local Docker PostgreSQL, API integration and Chrome',
      status: 'Passed',
      result: 'Business Notes built and saved a synthetic note using its own database. Integration tests verified migration replay, persistence across restart, and same-origin writes.',
      evidence: notes + '#local-business-app-template--1-december-2026',
    },
    {
      id: 'BUS-02',
      title: 'Sign in and enforce Business app roles',
      environment: 'Local OIDC fixture, PostgreSQL and Chrome',
      status: 'Passed',
      result: 'Anonymous and ungranted access were denied. Readers could view notes and Editors could write. The session survived restart and was revoked on sign-out.',
      evidence: notes + '#business-app-oidc-and-roles--1-december-2026',
    },
    {
      id: 'BUS-03',
      title: 'Verify Business app access on its own HTTPS origin',
      environment: 'Staging',
      status: 'Pending',
      result: 'The Business image, private database and Entra registration are prepared in Azure. The Business-only database login passed verification. Configure the runtime secrets and deploy before checking staging roles.',
      evidence: notes + '#business-azure-staging-preflight--1-december-2026',
    },
    {
      id: 'BUS-04',
      title: 'Rehearse the standalone Business HTTPS release',
      environment: 'Local HTTPS, OIDC fixture, isolated PostgreSQL and desktop Chrome',
      status: 'Passed',
      result: 'The independently packaged app verified secure sign-in, anonymous and ungranted denial, Reader access, Editor writes and persistence after restart.',
      evidence: notes + '#business-https-package-rehearsal--1-december-2026',
    },
    {
      id: 'BUS-05',
      title: 'Verify the Business app behind HTTPS ingress',
      environment: 'Local HTTPS ingress, OIDC fixture, isolated PostgreSQL and desktop Chrome',
      status: 'Passed',
      result: 'The packaged app rejected a direct plain HTTP request and passed role, secure-cookie, sign-out and restart checks through HTTPS ingress.',
      evidence: notes + '#business-azure-staging-preflight--1-december-2026',
    },
  ] satisfies readonly TestCase[],
};

const testAreas = [
  { id: 'delivery', label: 'Build & delivery', icon: 'build', prefixes: ['BUILD', 'CD'] },
  { id: 'catalogue', label: 'Catalogue & Hub', icon: 'apps', prefixes: ['REG', 'HUB'] },
  { id: 'identity', label: 'Identity & access', icon: 'lock', prefixes: ['AUTH'] },
  { id: 'releases', label: 'Releases & operations', icon: 'monitor_heart', prefixes: ['REL', 'OPS'] },
  { id: 'provisioning', label: 'Provisioning & app runtimes', icon: 'construction', prefixes: ['PROV', 'STUDIO', 'BUS'] },
];

export function summarizeTests(cases: readonly TestCase[]) {
  return testStatuses.map(status => ({
    status, count: cases.filter(testCase => testCase.status === status).length,
  }));
}

const areaByPrefix = new Map(testAreas.flatMap(area => area.prefixes.map(prefix => [prefix, area.id] as const)));
export const testGroups = testAreas.map(({ id, label, icon }) => {
  const cases = testSnapshot.cases.filter(testCase => (areaByPrefix.get(testCase.id.split('-', 1)[0]) ?? 'delivery') === id);
  return {
    id, label, icon, cases,
    summary: summarizeTests(cases).filter(item => item.count > 0),
  };
}).filter(group => group.cases.length > 0);
