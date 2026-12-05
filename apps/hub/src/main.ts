import { Component, DestroyRef, ElementRef, Injector, OnInit, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { Tooltip } from './tooltip';
import { Architecture } from './architecture';
import { Article } from './article';
import { ClientLogos } from './client-logos';
import { Landing } from './landing';
import { Drive } from './drive';
import { Operations } from './operations';
import { milestones, nextSteps, releaseGates } from './roadmap';
import { summarizeTests, testGroups, testSnapshot, testStatusIcons, type TestCase, type TestStatus } from './testing-cases';

type Profile = 'experience' | 'business' | 'intelligent';
type AppRecord = { id: string; name: string; profile: Profile; repositoryUrl?: string };
type SetupStep = { title: string; detail: string; command?: string };
type SetupSection = { title: string; intro: string; start: number; steps: SetupStep[] };

function shellQuote(value: string) {
  return /^[\w./:-]+$/.test(value) ? value : "'" + value.replaceAll("'", "'\\''") + "'";
}

function setupSections(app: AppRecord): SetupSection[] {
  if (app.profile === 'intelligent') {
    return [{
      title: 'Not available yet', intro: '', start: 1,
      steps: [{ title: 'No starter template yet', detail: 'Intelligent apps do not have a starter template yet. Register a Business app to start from the full-stack template.' }],
    }];
  }
  const folder = '../' + app.id;
  const business = app.profile === 'business';
  const repo = '<org>/' + app.id;
  const setup = 'node scripts/setup-app.mjs --profile ' + app.profile + ' ' + app.id + ' ' + shellQuote(app.name);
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
    { title: 'Before you start', intro: '', start: 1, steps: prerequisites },
    { title: 'Local development', intro: 'The app lives in its own repository next to the platform checkout. Its code never goes into the platform repository.', start: 2, steps: local },
  ];
  const next = 2 + local.length;
  if (!business) {
    sections.push({
      title: 'Publish', intro: '', start: next,
      steps: [{ title: 'Host the build', detail: 'Host the built dist/ directory on its own origin. Automated deployment for Experience apps is not available yet.' }],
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
type ReleaseStatus = { enabled: false } | {
  enabled: true;
  liveUrl: string;
  pointer: { current: string; previous: string | null } | null;
  previews: { commit: string; url: string; at: string }[];
  history: { id: string; at: string; current: string; previous: string | null; action: 'promote' | 'rollback' | 'pointer' }[];
};
type ReleaseChange = { action: 'promote' | 'rollback'; commit: string; expectedCurrent: string | null };
type ActionNotice = { message: string; state: 'healthy' | 'unavailable' };
type Session = {
  mode: 'local' | 'oidc';
  signedIn: boolean;
  displayName?: string;
  permissions: ('catalogue:read' | 'catalogue:register' | 'release:publish' | 'connector:manage')[];
};

@Component({
  selector: 'ls-root',
  imports: [FormsModule, DatePipe, Operations, Architecture, Drive, Article, ClientLogos, Landing, Tooltip],
  templateUrl: './hub.html',
})
class Hub implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly confirmation = viewChild<ElementRef<HTMLButtonElement>>('confirmRelease');
  private readonly sidebarToggle = viewChild<ElementRef<HTMLButtonElement>>('sidebarToggle');
  private readonly registerDialog = viewChild<ElementRef<HTMLDialogElement>>('registerDialog');
  private readonly deleteDialog = viewChild<ElementRef<HTMLDialogElement>>('deleteDialog');
  readonly logoManager = viewChild(ClientLogos);
  private releaseTrigger: HTMLElement | null = null;
  readonly articleRoute = /^\/articles(?:\/([^/]+))?\/?$/.exec(window.location.pathname);
  readonly catalogueRoute = /^\/catalogue\/?$/.test(window.location.pathname);
  readonly appRoute = /^\/apps\/([a-z0-9-]+)\/?$/.exec(window.location.pathname);
  readonly setupRoute = /^\/catalogue\/([a-z0-9-]+)\/setup\/?$/.exec(window.location.pathname);
  readonly view = this.getView();
  readonly primaryLinks = [
    { view: 'catalogue', label: 'Catalogue', icon: 'apps', keywords: 'applications registry register' },
    { view: 'articles', label: 'Articles', icon: 'article', keywords: 'finance explainer month-end close' },
    { view: 'drive', label: 'Drive', icon: 'folder_open', keywords: 'google files oauth connection' },
    { view: 'logos', label: 'Client logos', icon: 'business', keywords: 'client logo brand favicon assets' },
    { view: 'progress', label: 'Plan & progress', icon: 'assignment', keywords: 'roadmap milestones executive next steps' },
    { view: 'operations', label: 'Operations', icon: 'monitor_heart', keywords: 'health database cockpit deployment' },
  ];
  readonly secondaryLinks = [
    { view: 'testing', label: 'Testing', icon: 'fact_check', keywords: 'test cases results evidence' },
    { view: 'releases', label: 'Releases', icon: 'publish', keywords: 'preview publish promotion rollback history' },
    { view: 'architecture', label: 'Architecture', icon: 'account_tree', keywords: 'diagram design platform topology' },
  ];
  readonly navGroups = computed(() => [
    { label: 'Workspace', links: this.canManageLogos()
      ? this.primaryLinks
      : this.primaryLinks.filter(link => link.view !== 'logos') },
    { label: 'Platform', links: this.secondaryLinks },
  ]);
  private readonly mobileViewport = window.matchMedia('(max-width: 47rem)');
  readonly narrowWorkspace = signal(this.mobileViewport.matches);
  private readonly desktopSidebar = signal(sessionStorage.getItem('limestreet-sidebar') !== 'collapsed');
  private readonly mobileSidebar = signal(false);
  readonly sidebarOpen = computed(() => this.narrowWorkspace() ? this.mobileSidebar() : this.desktopSidebar());
  readonly workspaceQuery = signal('');
  readonly searchOpen = signal(false);
  readonly matchingPages = computed(() => {
    const query = this.workspaceQuery().trim().toLowerCase();
    if (!query) return [];
    return this.navGroups().flatMap(group => group.links.filter(link =>
      (link.label.toLowerCase() + ' ' + link.keywords).includes(query),
    ));
  });
  readonly catalogueSearchUrl = computed(() => '/catalogue?q=' + encodeURIComponent(this.workspaceQuery().trim()));
  readonly signInUrl = '/api/v1/auth/login?view=' + this.view;
  readonly milestones = milestones;
  readonly nextSteps = nextSteps;
  readonly releaseGates = releaseGates;
  readonly testSnapshot = testSnapshot;
  readonly testStatusFilter = signal<TestStatus | ''>('');
  readonly testStatusIcons = testStatusIcons;
  readonly selectedTestCase = signal<TestCase | null>(null);
  readonly testSummary = summarizeTests(testSnapshot.cases);
  readonly visibleTestGroups = computed(() => {
    const status = this.testStatusFilter();
    return testGroups.map(group => ({
      ...group,
      visibleCases: status ? group.cases.filter(testCase => testCase.status === status) : group.cases,
    })).filter(group => group.visibleCases.length > 0);
  });
  readonly releases = signal<ReleaseStatus | null>(null);
  readonly releasesFailed = signal(false);
  readonly releaseChange = signal<ReleaseChange | null>(null);
  readonly updatingRelease = signal(false);
  readonly releaseNotice = signal<ActionNotice | null>(null);
  readonly session = signal<Session | null>(null);
  readonly sessionFailed = signal(false);
  readonly signOutFailed = signal(false);
  readonly signingOut = signal(false);
  readonly canRead = computed(() => {
    const session = this.session();
    return !!session?.signedIn && session.permissions.includes('catalogue:read');
  });
  readonly canPublish = computed(() => this.session()?.permissions.includes('release:publish') ?? false);
  readonly canRegister = computed(() => this.session()?.permissions.includes('catalogue:register') ?? false);
  readonly canManageLogos = computed(() => this.session()?.permissions.includes('connector:manage') ?? false);
  readonly apps = signal<AppRecord[]>([]);
  readonly query = signal(new URLSearchParams(window.location.search).get('q')?.slice(0, 120) ?? '');
  readonly profileFilter = signal<Profile | ''>('');
  readonly visibleApps = computed(() => {
    const query = this.query().trim().toLowerCase();
    const profile = this.profileFilter();
    return this.apps().filter(app =>
      (!profile || app.profile === profile) &&
      (app.name.toLowerCase().includes(query) || app.id.includes(query)),
    );
  });
  readonly loading = signal(true);
  readonly loadFailed = signal(false);
  readonly saving = signal(false);
  readonly registrationError = signal('');
  readonly catalogueNotice = signal<ActionNotice | null>(null);
  readonly pendingDelete = signal<AppRecord | null>(null);
  readonly deleting = signal(false);
  readonly deleteError = signal('');
  private idEdited = false;
  readonly setupApp = computed(() => this.apps().find(app => app.id === this.setupRoute?.[1]) ?? null);
  readonly setupGuide = computed(() => {
    const app = this.setupApp();
    return app ? setupSections(app) : [];
  });
  readonly copiedCommand = signal<string | null>(null);
  id = '';
  name = '';
  profile: Profile = 'experience';

  copyCommand(command: string) {
    navigator.clipboard.writeText(command).then(
      () => this.copiedCommand.set(command),
      () => this.copiedCommand.set(null),
    );
  }

  setupUrl(app: AppRecord) {
    return '/catalogue/' + app.id + '/setup';
  }

  pageUrl(view: string) {
    return view === 'articles' || view === 'catalogue' ? '/' + view : '/?view=' + view;
  }

  private getView() {
    if (this.articleRoute) return 'articles';
    if (this.catalogueRoute) return 'catalogue';
    if (this.appRoute) return 'home';
    if (this.setupRoute) return 'setup';
    const params = new URLSearchParams(window.location.search);
    const view = params.get('view');
    if (view === 'articles') {
      window.history.replaceState(null, '', '/articles');
      return view;
    }
    if (view === 'catalogue') {
      const query = params.get('q');
      window.history.replaceState(null, '', '/catalogue' + (query ? '?q=' + encodeURIComponent(query) : ''));
      return view;
    }
    if (view === 'drive' || view === 'logos') return view;
    return view === 'progress' || view === 'releases' || view === 'testing' || view === 'operations' || view === 'architecture' ? view : 'home';
  }

  toggleSidebar() {
    if (this.narrowWorkspace()) {
      this.mobileSidebar.update(open => !open);
      return;
    }
    this.desktopSidebar.update(open => !open);
    sessionStorage.setItem('limestreet-sidebar', this.desktopSidebar() ? 'expanded' : 'collapsed');
  }

  closeSidebar(event: Event) {
    if (!this.sidebarOpen()) return;
    event.stopPropagation();
    this.toggleSidebar();
    this.sidebarToggle()?.nativeElement.focus();
  }

  dismissSearch(input: HTMLInputElement, event: Event) {
    if (!this.searchOpen() || !this.workspaceQuery().trim()) return;
    event.preventDefault();
    event.stopPropagation();
    input.focus();
    this.searchOpen.set(false);
  }

  closeSearchOnBlur(search: HTMLElement, target: EventTarget | null) {
    if (!(target instanceof Node) || !search.contains(target)) this.searchOpen.set(false);
  }

  submitWorkspaceSearch() {
    const query = this.workspaceQuery().trim().toLowerCase();
    if (!query) return;
    const page = this.matchingPages().find(link => link.label.toLowerCase() === query);
    window.location.assign(page ? this.pageUrl(page.view) : this.catalogueSearchUrl());
  }

  ngOnInit() {
    const onViewportChange = (event: MediaQueryListEvent) => {
      this.narrowWorkspace.set(event.matches);
      this.mobileSidebar.set(false);
    };
    this.mobileViewport.addEventListener('change', onViewportChange);
    this.destroyRef.onDestroy(() => this.mobileViewport.removeEventListener('change', onViewportChange));
    if (this.view !== 'home' && this.view !== 'articles') this.loadSession();
  }

  loadSession(loadCatalogue = true) {
    this.sessionFailed.set(false);
    this.http.get<Session>('/api/v1/auth/session').subscribe({
      next: current => {
        this.session.set(current);
        if (!loadCatalogue || !this.canRead()) return;
        if (this.view === 'catalogue' || this.view === 'setup') this.load();
        if (this.view === 'releases') this.loadReleases();
      },
      error: () => this.sessionFailed.set(true),
    });
  }

  openTestCase(testCase: TestCase, dialog: HTMLDialogElement, trigger: HTMLButtonElement) {
    trigger.focus({ preventScroll: true });
    this.selectedTestCase.set(testCase);
    afterNextRender(() => dialog.showModal(), { injector: this.injector });
  }

  loadReleases() {
    this.releasesFailed.set(false);
    this.http.get<ReleaseStatus>('/api/v1/releases').subscribe({
      next: data => this.releases.set(data),
      error: (error: HttpErrorResponse) => {
        this.releasesFailed.set(true);
        if (error.status === 401 || error.status === 403) {
          this.releases.set(null);
          this.refreshAccess(false);
        }
      },
    });
  }

  requestReleaseChange(action: ReleaseChange['action'], commit: string, event: Event) {
    const releases = this.releases();
    if (!releases?.enabled || this.updatingRelease() || !this.canPublish()) return;
    this.releaseNotice.set(null);
    this.releaseTrigger = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    this.releaseChange.set({ action, commit, expectedCurrent: releases.pointer?.current ?? null });
    afterNextRender(() => this.confirmation()?.nativeElement.focus(), { injector: this.injector });
  }

  cancelReleaseChange() {
    this.releaseChange.set(null);
    this.releaseTrigger?.focus();
    this.releaseTrigger = null;
  }

  confirmReleaseChange() {
    const change = this.releaseChange();
    if (!change || this.updatingRelease() || !this.canPublish()) return;
    this.updatingRelease.set(true);
    this.releaseTrigger = null;
    this.http.post('/api/v1/releases/' + change.action, {
      commit: change.commit, expectedCurrent: change.expectedCurrent,
    }).subscribe({
      next: () => {
        this.updatingRelease.set(false);
        this.releaseChange.set(null);
        this.releaseNotice.set({ message: 'Live release updated.', state: 'healthy' });
        this.loadReleases();
      },
      error: (error: HttpErrorResponse) => {
        this.updatingRelease.set(false);
        this.releaseChange.set(null);
        const message = error.status === 409
          ? 'The release changed or failed verification. Review the refreshed list before retrying.'
          : 'The update could not be confirmed. Check the live release before retrying.';
        this.releaseNotice.set({ message, state: 'unavailable' });
        this.loadReleases();
      },
    });
  }

  signOut() {
    this.signOutFailed.set(false);
    this.signingOut.set(true);
    this.http.post('/api/v1/auth/logout', null).subscribe({
      next: () => window.location.replace('/'),
      error: () => {
        this.signOutFailed.set(true);
        this.signingOut.set(false);
      },
    });
  }

  private refreshAccess(loadCatalogue = true) {
    this.apps.set([]);
    this.id = '';
    this.name = '';
    this.session.set(null);
    this.loadSession(loadCatalogue);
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
        if (error.status === 401 || error.status === 403) this.refreshAccess(false);
      },
    });
  }

  openRegistration() {
    if (!this.canRegister()) return;
    this.id = '';
    this.name = '';
    this.profile = 'experience';
    this.idEdited = false;
    this.registrationError.set('');
    this.registerDialog()?.nativeElement.showModal();
  }

  holdWhileBusy(event: Event, busy: boolean) {
    if (busy) event.preventDefault();
  }

  closeRegistration() {
    if (!this.saving()) this.registerDialog()?.nativeElement.close();
  }

  nameChanged(name: string) {
    this.name = name;
    if (!this.idEdited) {
      this.id = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 63).replace(/-+$/, '');
    }
  }

  idChanged(id: string) {
    this.id = id;
    this.idEdited = !!id;
  }

  requestDelete(app: AppRecord) {
    if (!this.canRegister()) return;
    this.deleteError.set('');
    this.pendingDelete.set(app);
    afterNextRender(() => this.deleteDialog()?.nativeElement.showModal(), { injector: this.injector });
  }

  closeDelete() {
    if (!this.deleting()) this.deleteDialog()?.nativeElement.close();
  }

  confirmDelete() {
    const app = this.pendingDelete();
    if (!app || this.deleting() || !this.canRegister()) return;
    this.deleting.set(true);
    this.deleteError.set('');
    this.http.delete('/api/v1/apps/' + encodeURIComponent(app.id)).subscribe({
      next: () => this.removed(app),
      error: (error: HttpErrorResponse) => {
        this.deleting.set(false);
        if (error.status === 404) {
          this.deleteDialog()?.nativeElement.close();
          this.catalogueNotice.set({ message: app.name + ' was not found in the catalogue. The list has been refreshed.', state: 'unavailable' });
          this.load();
          return;
        }
        if (error.status === 401 || error.status === 403) {
          this.deleteDialog()?.nativeElement.close();
          this.catalogueNotice.set({ message: 'Your access changed. Check your permissions before retrying.', state: 'unavailable' });
          this.refreshAccess();
          return;
        }
        this.deleteError.set(app.name + ' could not be deleted. Check the catalogue and try again.');
      },
    });
  }

  private removed(app: AppRecord) {
    this.deleting.set(false);
    this.deleteDialog()?.nativeElement.close();
    this.apps.update(apps => apps.filter(item => item.id !== app.id));
    this.catalogueNotice.set({ message: app.name + ' was deleted.', state: 'healthy' });
  }

  create() {
    if (this.saving() || !this.canRegister()) return;
    this.saving.set(true);
    this.registrationError.set('');
    this.http.post<AppRecord>('/api/v1/apps', {
      id: this.id,
      name: this.name.trim(),
      profile: this.profile,
    }).subscribe({
      next: app => {
        this.saving.set(false);
        this.registerDialog()?.nativeElement.close();
        this.catalogueNotice.set({ message: app.name + ' was added.', state: 'healthy' });
        this.id = '';
        this.name = '';
        this.load();
      },
      error: (error: HttpErrorResponse) => {
        this.saving.set(false);
        if (error.status === 401 || error.status === 403) {
          this.registerDialog()?.nativeElement.close();
          this.catalogueNotice.set({ message: 'Your access changed. Check your permissions before retrying.', state: 'unavailable' });
          this.refreshAccess();
          return;
        }
        const message = error.status === 409
          ? 'This application ID is already registered.'
          : error.status === 400
            ? 'Check the application name, ID and profile.'
            : 'The application could not be added. Check the catalogue before retrying.';
        this.registrationError.set(message);
      },
    });
  }
}

void bootstrapApplication(Hub, { providers: [provideHttpClient()] });
