import { Component, DestroyRef, ElementRef, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { FormsModule } from '@angular/forms';
import { HttpClient, provideHttpClient } from '@angular/common/http';
import { RouterOutlet, provideRouter, withComponentInputBinding } from '@angular/router';
import { Landing } from './landing';
import { findPage, matchPage, navGroups, pages } from './pages/registry';
import { routes } from './pages/routes';
import { SessionStore } from './session';
import { Tooltip } from './tooltip';

@Component({
  selector: 'ls-root',
  imports: [FormsModule, RouterOutlet, Landing, Tooltip],
  templateUrl: './hub.html',
})
class Hub implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly store = inject(SessionStore);
  private readonly sidebarToggle = viewChild<ElementRef<HTMLButtonElement>>('sidebarToggle');
  readonly appRoute = /^\/apps\/([a-z0-9-]+)\/?$/.exec(window.location.pathname);
  readonly view = this.getView();
  readonly publicPage = !!findPage(this.view)?.public;
  readonly standalonePage = this.view === 'landing' || this.view === 'proposals';
  readonly session = this.store.session;
  readonly sessionFailed = this.store.failed;
  readonly canRead = this.store.canRead;
  readonly navGroups = computed(() => navGroups.map(label => ({
    label,
    links: pages
      .filter(page => page.group === label && (!page.permission || this.store.can(page.permission)))
      .map(page => ({ view: page.path, label: page.label, icon: page.icon, keywords: page.keywords })),
  })));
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
  readonly signInUrl = this.view === 'tests'
    ? '/api/v1/auth/login?returnTo=' + encodeURIComponent(location.pathname)
    : '/api/v1/auth/login?view=' + this.view;
  readonly signOutFailed = signal(false);
  readonly signingOut = signal(false);

  pageUrl(view: string) {
    return '/' + view;
  }

  loadSession() {
    this.store.load();
  }

  private getView() {
    if (this.appRoute) return 'home';
    const { pathname, search, hash } = window.location;
    if (pathname === '/proposals' || pathname.startsWith('/proposals/')) return 'proposals';
    if (/^\/landing(\/products\/[a-z0-9-]+)?\/?$/.test(pathname)) return 'landing';
    if (/^\/articles\/offerings\/?$/.test(pathname)) {
      window.history.replaceState(null, '', '/landing' + search + hash);
      return 'landing';
    }
    if (/^\/limestreet\/?$/.test(pathname)) return 'home';
    if (pathname === '/') {
      // Links from before top-level page URLs used /?view=<page>.
      const params = new URLSearchParams(search);
      const legacy = findPage(params.get('view') ?? undefined);
      if (!legacy) {
        window.history.replaceState(null, '', '/landing' + search + hash);
        return 'landing';
      }
      params.delete('view');
      const rest = params.toString();
      window.history.replaceState(null, '', '/' + legacy.path + (rest ? '?' + rest : '') + hash);
      return legacy.path;
    }
    return matchPage(pathname)?.path ?? 'home';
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
    if (this.view !== 'home' && this.view !== 'proposals') this.store.load();
  }

  signOut() {
    this.signOutFailed.set(false);
    this.signingOut.set(true);
    this.http.post('/api/v1/auth/logout', null).subscribe({
      next: () => window.location.replace('/limestreet'),
      error: () => {
        this.signOutFailed.set(true);
        this.signingOut.set(false);
      },
    });
  }
}

void bootstrapApplication(Hub, { providers: [provideHttpClient(), provideRouter(routes, withComponentInputBinding())] });
