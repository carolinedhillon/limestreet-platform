type Status = 'Verified' | 'In progress' | 'Planned';
type Milestone = {
  title: string;
  status: Status;
  outcome: string;
  steps: readonly string[];
  acceptance: string;
};

export const milestones: readonly Milestone[] = [
  {
    title: 'Platform foundation',
    status: 'Verified',
    outcome: 'Run the Hub and Control API locally with a durable application catalogue.',
    steps: [
      'Install locked dependencies and build both workspaces on Node.js 22.',
      'Start PostgreSQL, apply migrations and seed Discussion Studio.',
      'Verify app registration, duplicate handling and persistence after restart.',
    ],
    acceptance: 'Both builds and the registry integration suite pass on PostgreSQL 17.',
  },
  {
    title: 'Identity and shared access',
    status: 'In progress',
    outcome: 'Give teams access to the catalogue and publishing workflows by role.',
    steps: [
      'Verify OIDC sign-in and the reader, registrar and publisher permission matrix locally.',
      'Confirm the reader and ungranted account behaviour against the staging identity provider.',
      'Record the results and review the controls required before shared access.',
    ],
    acceptance: 'The target environment passes sign-in and both allow and deny cases.',
  },
  {
    title: 'Independent app publishing',
    status: 'In progress',
    outcome: 'Preview, promote and roll back an application on a separate origin.',
    steps: [
      'Build and verify immutable Discussion Studio artifacts with source and content digests.',
      'Verified preview, promotion and rollback in the local fixture and on the reference host.',
      'Complete a live Hub publish and rollback once runtime storage access is available.',
    ],
    acceptance: 'An authorized publisher can move the live pointer and see the resulting deployment history.',
  },
  {
    title: 'Repeatable platform delivery',
    status: 'In progress',
    outcome: 'Build and package the platform from a known commit and verify a deployment.',
    steps: [
      'Use the locked CI build and package the tested Hub and API.',
      'Verify local service availability and build provenance from Operations.',
      'Configure the scoped staging workload identity before verifying an Azure pipeline deployment.',
    ],
    acceptance: 'The active staging revision can be traced to a tested commit and passes readiness checks.',
  },
  {
    title: 'Repository provisioning and Studio',
    status: 'In progress',
    outcome: 'Start an independently deployable app from a repeatable template.',
    steps: [
      'Verified the local template contract, manifest validation and an independent offline build.',
      'Verified private repository creation with the scoped GitHub App and confirmed its local catalogue entry.',
      'Verified the Experience workspace and portable agent instructions. Extend the pattern to a full-stack template.',
    ],
    acceptance: 'A new app can be provisioned, opened in Studio and built independently of the platform.',
  },
];

export const nextSteps = [
  { title: 'Verify the local platform', detail: 'Check the cockpit after restarting the Hub and Control API. Run the build, unit and PostgreSQL integration checks before changing the roadmap status.' },
  { title: 'Define the full-stack template', detail: 'Specify a Business app template with its own backend and database. Carry over the verified Studio workspace and independent build conventions.' },
];

export const releaseGates = [
  'Complete live Entra reader and ungranted account checks before shared access.',
  'Grant the runtime identity access to the reference storage container before verifying live Hub promotion and rollback.',
  'Configure the scoped federated CI identity before deploying the platform to Azure through the pipeline.',
];
