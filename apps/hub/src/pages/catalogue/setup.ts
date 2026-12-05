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
  return [
    {
      title: 'Before you start', intro: 'A page ships with the Hub. It lives in the platform repository, so it needs no repository, sign-in or database of its own.', start: 1,
      steps: [{ title: 'Check your tools', detail: 'You need Node.js 22 and Git. Run the commands on this page from your platform checkout.', command: 'node --version && git --version' }],
    },
    {
      title: 'Create the page', intro: 'Creates a placeholder route and registers it in the Hub. Safe to rerun.', start: 2,
      steps: [{
        title: 'Scaffold the route',
        detail: 'Creates apps/hub/src/pages/' + app.id + ' with placeholder content and adds it to the Hub page registry.',
        command: 'node scripts/setup-page.mjs ' + app.id + ' ' + shellQuote(app.name),
      }],
    },
    {
      title: 'Build it in VS Code', intro: 'Build the page with your coding agent in the platform checkout.', start: 3,
      steps: [
        { title: 'Open the platform in VS Code', detail: 'Open the platform checkout so the agent can see the Hub and the platform services.', command: 'code .' },
        { title: 'Ask your agent to build the page', detail: 'Describe what the page should show. The agent can use Angular for the front end and the platform front-end and back-end services for data. Ask it to keep the placeholder route and its registry entry.' },
        { title: 'Run the Hub locally', detail: 'Start the Hub and open the page at its route.', command: 'npm run dev --workspace apps/hub' },
      ],
    },
  ];
}

function setupSections(app: AppRecord): SetupSection[] {
  if (app.kind === 'page') return pageSections(app);
  const folder = '../' + app.id;
  const business = app.backend;
  const repo = '<org>/' + app.id;
  const setup = 'node scripts/setup-app.mjs ' + (business ? '--backend ' : '') + app.id + ' ' + shellQuote(app.name);
  const prepares = business
    ? ', gives it its own PostgreSQL database, then installs, migrates and builds the app.'
    : ', then installs and builds the app.';

  const prerequisites: SetupStep[] = [{
    title: 'Check your tools',
    detail: business
      ? 'You need Node.js 22, Git, Docker, the GitHub CLI signed in to your organization and, for Azure staging, the Azure CLI signed in to the staging subscription. Run the commands on this page from your platform checkout unless a step changes directory.'
      : 'You need Node.js 22, Git and the GitHub CLI signed in to your organization. Run the commands on this page from your platform checkout unless a step changes directory.',
    command: business ? 'node --version && docker info --format "{{.ServerVersion}}" && gh auth status && az account show --query name -o tsv' : 'node --version && gh auth status',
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
      detail: business ? 'Use the workspace tasks to install, migrate, build and start.' : 'Use the workspace tasks to install and build.',
      command: 'code ' + folder + '/studio.code-workspace',
    },
    business
      ? { title: 'Run it locally', detail: 'Open the local address printed by the setup script.', command: 'cd ' + folder + ' && npm start' }
      : { title: 'Run it locally', detail: 'Serve dist/ with the command printed by the setup script.' },
  ];
  if (!app.repositoryUrl) {
    local.push({
      title: 'Push to GitHub',
      detail: 'Replace <org> with your GitHub organization. The app keeps its own private repository' + (business ? ', which includes the deploy workflow.' : '.'),
      command: 'cd ' + folder + " && git add -A && git commit -m 'Initial commit' && gh repo create " + repo + ' --private --source . --push',
    });
  }

  const sections: SetupSection[] = [
    { title: 'Before you start', intro: 'To set the app up yourself instead, follow these steps.', start: 1, steps: prerequisites },
    { title: 'Local development', intro: 'The app lives in its own repository next to the platform checkout. Its code never goes into the platform repository.', start: 2, steps: local },
  ];
  const next = 2 + local.length;
  if (!business) {
    sections.push({
      title: 'Publish', intro: '', start: next,
      steps: [{ title: 'Host the build', detail: 'Host the built dist/ directory on its own origin. Automated deployment for apps without a backend is not available yet.' }],
    });
    return sections;
  }
  const azure = 'npm run app:azure -- ' + app.id + ' ' + shellQuote(app.name) + ' --repo ' + repo;
  sections.push({
    title: 'Azure staging',
    intro: 'Staging serves the app at https://' + app.id + '.<your domain> from its own Container App and database. Do this once per app; after that, pushes to main deploy automatically.',
    start: next,
    steps: [
      {
        title: 'Add the staging settings',
        detail: 'Add these lines to .env in your platform checkout, the same file the Control API reads. Do not put them in the app\'s own .env, which only configures its local database and port. Use the resource group and Container App from the platform\'s CI variables, and the parent domain for app subdomains.',
        command: 'AZURE_STAGING_RESOURCE_GROUP=<resource group>\nAZURE_STAGING_APP=<platform container app>\nLIMESTREET_APP_DOMAIN=<your domain>',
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
      'Build the Limestreet page "' + app.name + '" in my platform checkout.',
      '',
      '- Page ID: ' + app.id,
      '- Type: page, a Hub route with no repository, sign-in or database',
      '- Setup guide: ' + origin + setupUrl(app),
      '',
      'Start from the placeholder route that the setup script created, use Angular and the platform services for data, and run the Hub locally so I can see the page.',
      'Ask me before you change shared platform code or push to GitHub.',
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
  if (app.backend) lines.push('Then preview the Azure staging plan without creating anything.');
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
