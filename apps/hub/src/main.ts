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
  readonly logoManager = viewChild(ClientLogos);
  private releaseTrigger: HTMLElement | null = null;
  readonly articleRoute = /^\/articles(?:\/([^/]+))?\/?$/.exec(window.location.pathname);
  readonly appRoute = /^\/apps\/([a-z0-9-]+)\/?$/.exec(window.location.pathname);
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
  readonly catalogueSearchUrl = computed(() => '/?view=catalogue&q=' + encodeURIComponent(this.workspaceQuery().trim()));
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
  readonly registrationNotice = signal<ActionNotice | null>(null);
  id = '';
  name = '';
  profile: Profile = 'experience';

  pageUrl(view: string) {
    return view === 'articles' ? '/articles' : '/?view=' + view;
  }

  private getView() {
    if (this.articleRoute) return 'articles';
    if (this.appRoute) return 'home';
    const view = new URLSearchParams(window.location.search).get('view');
    if (view === 'articles') {
      window.history.replaceState(null, '', '/articles');
      return view;
    }
    if (view === 'drive' || view === 'logos') return view;
    return view === 'catalogue' || view === 'progress' || view === 'releases' || view === 'testing' || view === 'operations' || view === 'architecture' ? view : 'home';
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
        if (this.view === 'catalogue') this.load();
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

  create() {
    if (this.saving() || !this.canRegister()) return;
    this.saving.set(true);
    this.registrationNotice.set(null);
    this.http.post<AppRecord>('/api/v1/apps', {
      id: this.id,
      name: this.name.trim(),
      profile: this.profile,
    }).subscribe({
      next: app => {
        this.saving.set(false);
        this.registrationNotice.set({ message: app.name + ' was registered.', state: 'healthy' });
        this.id = '';
        this.name = '';
        this.load();
      },
      error: (error: HttpErrorResponse) => {
        this.saving.set(false);
        if (error.status === 401 || error.status === 403) {
          this.registrationNotice.set({ message: 'Your access changed. Check your permissions before retrying.', state: 'unavailable' });
          this.refreshAccess();
          return;
        }
        const message = error.status === 409
          ? 'This application ID is already registered.'
          : error.status === 400
            ? 'Check the application name, ID and profile.'
            : 'Registration could not be completed. Check the catalogue before retrying.';
        this.registrationNotice.set({ message, state: 'unavailable' });
      },
    });
  }
}

void bootstrapApplication(Hub, { providers: [provideHttpClient()] });
