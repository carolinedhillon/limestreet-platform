import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { PageHeading } from '../../page-heading';
import { SessionStore } from '../../session';
import { Tooltip } from '../../tooltip';
import { kindLabels, setupUrl, type AppRecord } from './apps';

type SetupStep = { title: string; detail: string; command?: string };
type SetupSection = { title: string; intro: string; start: number; steps: SetupStep[] };

function shellQuote(value: string) {
  return /^[\w./:-]+$/.test(value) ? value : "'" + value.replaceAll("'", "'\\''") + "'";
}

function pageSections(app: AppRecord): SetupSection[] {
  const branch = 'page/' + app.id;
  return [
    {
      title: 'Before you start', intro: 'To build the page yourself instead, follow these steps. A page ships with the Hub from the platform repository, so it needs no repository, sign-in or database of its own.', start: 1,
      steps: [{ title: 'Check your tools', detail: 'You need Node.js 22, Git and the GitHub CLI. Run the commands on this page from your platform checkout.', command: 'node --version && git --version && gh auth status' }],
    },
    {
      title: 'Create the page', intro: '', start: 2,
      steps: [
        { title: 'Start a branch', detail: 'Pushes to main deploy the Hub, so build the page on its own branch.', command: 'git switch -c ' + branch },
        {
          title: 'Scaffold the route',
          detail: 'Creates apps/hub/src/pages/' + app.id + ' with placeholder content and adds it to the Hub page registry. Safe to rerun.',
          command: 'node scripts/setup-page.mjs ' + app.id + ' ' + shellQuote(app.name),
        },
      ],
    },
    {
      title: 'Build and run it', intro: 'Build the page in apps/hub/src/pages/' + app.id + ' with Angular, the shared Hub styles and the Control API for data.', start: 4,
      steps: [
        { title: 'Start the Control API', detail: 'In one terminal. The Hub needs it for your session and data.', command: 'npm run dev:api' },
        { title: 'Start the Hub', detail: 'In a second terminal, then open http://127.0.0.1:4200/' + app.id + '.', command: 'npm run dev:hub' },
        { title: 'Check the build', detail: 'Builds the Hub and runs the platform tests before you share the page.', command: 'npm run build -w @limestreet/hub && npm test' },
      ],
    },
    {
      title: 'Share it', intro: '', start: 7,
      steps: [{
        title: 'Open a pull request',
        detail: 'The page deploys with the Hub once the pull request is merged into main.',
        command: 'git add apps/hub/src/pages && git commit -m ' + shellQuote('feat: add the ' + app.name + ' page') + ' && gh pr create --fill',
      }],
    },
  ];
}

function setupSections(app: AppRecord): SetupSection[] {
  if (app.kind === 'page') return pageSections(app);
  const folder = '../' + app.id;
  const repo = 'limestreet-platform/' + app.id;
  const setup = 'node scripts/setup-app.mjs --backend ' + app.id + ' ' + shellQuote(app.name);
  const prepares = ', gives it its own PostgreSQL database, then installs, migrates and builds the app.';

  const prerequisites: SetupStep[] = [{
    title: 'Check your tools',
    detail: 'You need Node.js 22, Git, Docker, the GitHub CLI signed in to your organization and, for Azure staging, the Azure CLI signed in to the staging subscription. Run the commands on this page from your platform checkout unless a step changes directory.',
    command: 'node --version && docker info --format "{{.ServerVersion}}" && gh auth status && az account show --query name -o tsv',
  }];

  const local: SetupStep[] = [
    app.repositoryUrl
      ? {
        title: 'Clone and set up the app',
        detail: 'Clones the app repository into ' + folder + prepares,
        command: 'git clone ' + shellQuote(app.repositoryUrl) + ' ' + folder + ' && ' + setup,
      }
      : {
        title: 'Create the app repository',
        detail: 'Creates ' + folder + ' next to the platform checkout with its own Git history' + prepares + ' Safe to rerun.',
        command: setup,
      },
    {
      title: 'Open it in Studio',
      detail: 'Use the workspace tasks to install, migrate, build and start. The app\'s AGENTS.md tells your agent how to work in it.',
      command: 'code ' + folder + '/studio.code-workspace',
    },
    { title: 'Run it locally', detail: 'Open the local address printed by the setup script and check /api/health.', command: 'cd ' + folder + ' && npm start' },
  ];
  if (!app.repositoryUrl) {
    local.push({
      title: 'Push to GitHub',
      detail: 'Creates the app in the limestreet-platform organization. The app keeps its own private repository, which includes the deploy workflow.',
      command: 'cd ' + folder + " && git add -A && git commit -m 'Initial commit' && gh repo create " + repo + ' --private --source . --push',
    });
  }

  const sections: SetupSection[] = [
    { title: 'Before you start', intro: 'To set the app up yourself instead, follow these steps.', start: 1, steps: prerequisites },
    { title: 'Local development', intro: 'The app lives in its own repository next to the platform checkout. Its code never goes into the platform repository.', start: 2, steps: local },
  ];
  const next = 2 + local.length;
  const azure = 'npm run app:azure -- ' + app.id + ' ' + shellQuote(app.name) + ' --repo ' + repo;
  sections.push({
    title: 'Azure staging',
    intro: 'Staging serves the app at https://' + app.id + '.<your domain> from its own Container App and database. Do this once per app; after that, pushes to main deploy automatically.',
    start: next,
    steps: [
      {
        title: 'Add the staging settings',
        detail: 'Add these lines to .env in your platform checkout, the same file the Control API reads. Do not put them in the app\'s own .env, which only configures its local database and port. The first two values are the Limestreet staging defaults; replace the domain with the parent domain for app subdomains.',
        command: 'AZURE_STAGING_RESOURCE_GROUP=rg-limestreet-staging-uks\nAZURE_STAGING_APP=limestreet-staging\nLIMESTREET_APP_DOMAIN=<your domain>',
      },
      {
        title: 'Preview the plan',
        detail: 'Reads Azure and GitHub without changing anything, then lists the resources it would create.',
        command: azure,
      },
      {
        title: 'Create the staging resources',
        detail: 'Creates the sign-in registration and roles, the app database, the Container App with its first image, and deploy access for the main branch of the repository. It then prints two DNS records.',
        command: azure + ' --yes',
      },
      {
        title: 'Add the DNS records',
        detail: 'At your DNS provider, add the CNAME for ' + app.id + '.<your domain> and the asuid TXT record printed in the previous step. When they resolve, run the previous command again to bind the domain with a managed certificate.',
        command: 'dig +short CNAME ' + app.id + '.<your domain> && dig +short TXT asuid.' + app.id + '.<your domain>',
      },
      {
        title: 'Run the first deployment',
        detail: 'Starts the deploy workflow on main and follows it. From then on, every push to main builds the app in GitHub Actions and rolls out a new staging revision. Pull requests only build.',
        command: 'cd ' + folder + ' && gh workflow run deploy.yml --ref main && sleep 5 && gh run watch',
      },
    ],
  });
  return sections;
}

export function agentPrompt(app: AppRecord, origin: string) {
  if (app.kind === 'page') {
    return [
      'Use the limestreet-app skill to build the Limestreet page "' + app.name + '" in my platform checkout.',
      '',
      '- Page ID: ' + app.id,
      '- Type: page, a Hub route with no repository, sign-in or database',
      '- Setup guide: ' + origin + setupUrl(app),
      '',
      'Work on a page/' + app.id + ' branch, scaffold the route, build it with Angular and the platform services, and run the Hub locally so I can see it.',
      'Ask me before you change shared platform code, push to GitHub or open a pull request.',
    ].join('\n');
  }
  const lines = [
    'Use the limestreet-app skill to set up the Limestreet application "' + app.name + '".',
    '',
    '- Application ID: ' + app.id,
    '- Type: application, with its own repository, API and PostgreSQL database',
    '- Repository: ' + (app.repositoryUrl ?? 'none yet, create it from the Limestreet template'),
    '- Setup guide: ' + origin + setupUrl(app),
    '',
    'Set it up next to my Limestreet platform checkout, run it locally and tell me the local address.',
  ];
  lines.push('Then preview the Azure staging plan without creating anything.');
  lines.push('Ask me before you push to GitHub, create Azure resources or deploy.');
  return lines.join('\n');
}

@Component({
  selector: 'ls-setup-page',
  host: { class: 'hub-page' },
  imports: [PageHeading, Tooltip],
  templateUrl: './setup.html',
})
export class SetupPage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionStore);
  readonly id = input.required<string>();
  readonly apps = signal<AppRecord[]>([]);
  readonly loading = signal(true);
  readonly loadFailed = signal(false);
  readonly setupApp = computed(() => this.apps().find(app => app.id === this.id()) ?? null);
  readonly setupGuide = computed(() => {
    const app = this.setupApp();
    return app ? setupSections(app) : [];
  });
  readonly agentPrompt = computed(() => {
    const app = this.setupApp();
    return app ? agentPrompt(app, window.location.origin) : '';
  });
  readonly kindLabel = computed(() => {
    const app = this.setupApp();
    return app ? kindLabels[app.kind] : '';
  });
  readonly isApplication = computed(() => this.setupApp()?.kind === 'application');
  readonly installSkill = 'npx skills add limestreet-platform/platform --skill limestreet-app';
  readonly copiedCommand = signal<string | null>(null);

  ngOnInit() {
    this.load();
  }

  load() {
    this.loading.set(true);
    this.loadFailed.set(false);
    this.http.get<AppRecord[]>('/api/v1/apps').subscribe({
      next: apps => {
        this.apps.set(apps);
        this.loading.set(false);
      },
      error: (error: HttpErrorResponse) => {
        this.loading.set(false);
        this.loadFailed.set(true);
        if (error.status === 401 || error.status === 403) this.session.load();
      },
    });
  }

  copyCommand(command: string) {
    navigator.clipboard.writeText(command).then(
      () => this.copiedCommand.set(command),
      () => this.copiedCommand.set(null),
    );
  }
}
