import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpErrorResponse, provideHttpClient } from '@angular/common/http';

type Profile = 'experience' | 'business' | 'intelligent';
type AppRecord = { id: string; name: string; profile: Profile };
type Session = {
  mode: 'local' | 'oidc';
  signedIn: boolean;
  permissions: ('catalogue:read' | 'catalogue:register')[];
};

@Component({
  selector: 'ls-root',
  imports: [FormsModule],
  templateUrl: './hub.html',
})
class Hub implements OnInit {
  private readonly http = inject(HttpClient);
  readonly progressView = new URLSearchParams(window.location.search).get('view') === 'progress';
  readonly signInUrl = '/api/v1/auth/login' + (this.progressView ? '?view=progress' : '');
  readonly session = signal<Session | null>(null);
  readonly sessionFailed = signal(false);
  readonly signOutFailed = signal(false);
  readonly signingOut = signal(false);
  readonly canRead = computed(() => this.session()?.permissions.includes('catalogue:read') ?? false);
  readonly canRegister = computed(() => this.session()?.permissions.includes('catalogue:register') ?? false);
  readonly apps = signal<AppRecord[]>([]);
  readonly query = signal('');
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
  readonly status = signal('');
  id = '';
  name = '';
  profile: Profile = 'experience';

  ngOnInit() {
    this.loadSession();
  }

  loadSession(loadCatalogue = true) {
    this.sessionFailed.set(false);
    this.http.get<Session>('/api/v1/auth/session').subscribe({
      next: current => {
        this.session.set(current);
        if (loadCatalogue && this.canRead() && !this.progressView) this.load();
      },
      error: () => this.sessionFailed.set(true),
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
    this.status.set('');
    this.http.post<AppRecord>('/api/v1/apps', {
      id: this.id,
      name: this.name.trim(),
      profile: this.profile,
    }).subscribe({
      next: app => {
        this.saving.set(false);
        this.status.set(app.name + ' was registered.');
        this.id = '';
        this.name = '';
        this.load();
      },
      error: (error: HttpErrorResponse) => {
        this.saving.set(false);
        if (error.status === 401 || error.status === 403) {
          this.status.set('Your access changed. Check your permissions before retrying.');
          this.refreshAccess();
          return;
        }
        this.status.set(error.status === 409
          ? 'This application ID is already registered.'
          : error.status === 400
            ? 'Check the application name, ID and profile.'
            : 'Registration could not be completed. Check the catalogue before retrying.');
      },
    });
  }
}

void bootstrapApplication(Hub, { providers: [provideHttpClient()] });
