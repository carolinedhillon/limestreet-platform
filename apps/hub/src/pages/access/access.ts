import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PageHeading } from '../../page-heading';
import { SessionStore } from '../../session';
import { Tooltip } from '../../tooltip';

type Role = { id: string; value: string; name: string; description: string };
type Assignment = { id: string; principalId: string; principalType: string; name: string; email: string | null; role: string | null };
type ManagedApp = { id: string; name: string; roles: Role[]; assignments: Assignment[] };
type Change = { id: string; actor: string; action: 'invited' | 'assigned' | 'removed'; appId: string; person: string; role: string | null; at: string };
type Overview = { enabled: false } | { enabled: true; apps: ManagedApp[]; recent: Change[] };
type AssignResult = { user: { name: string; email: string }; invited: boolean; added: string[]; unchanged: string[] };
type Notice = { message: string; state: 'healthy' | 'unavailable' };
const api = '/api/v1/access';

@Component({
  selector: 'ls-access-page',
  host: { class: 'hub-page' },
  imports: [DatePipe, FormsModule, PageHeading, Tooltip],
  templateUrl: './access.html',
})
export class AccessPage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionStore);
  readonly canManage = this.session.canManageAccess;
  readonly overview = signal<Overview | null>(null);
  readonly loadError = signal('');
  readonly saving = signal(false);
  readonly notice = signal<Notice | null>(null);
  readonly notFound = signal('');
  readonly removing = signal<{ app: ManagedApp; assignment: Assignment } | null>(null);
  readonly email = signal('');
  readonly appId = signal('');
  readonly roles = signal<string[]>([]);
  readonly apps = computed(() => {
    const overview = this.overview();
    return overview?.enabled ? overview.apps : [];
  });
  readonly selectedApp = computed(() => this.apps().find(app => app.id === this.appId()));
  readonly appNames = computed(() => new Map(this.apps().map(app => [app.id, app.name])));

  ngOnInit() {
    if (this.canManage()) this.load();
  }

  load() {
    this.loadError.set('');
    this.http.get<Overview>(api).subscribe({
      next: overview => {
        this.overview.set(overview);
        if (overview.enabled && !overview.apps.some(app => app.id === this.appId())) this.chooseApp(overview.apps[0]?.id ?? '');
      },
      error: (error: HttpErrorResponse) => {
        this.loadError.set(this.message(error, 'Could not load access from Microsoft Entra ID.'));
        if (error.status === 401 || error.status === 403) this.session.load();
      },
    });
  }

  chooseApp(id: string) {
    this.appId.set(id);
    this.roles.set([]);
    this.notFound.set('');
  }

  toggleRole(value: string, checked: boolean) {
    this.roles.update(roles => checked ? [...roles, value] : roles.filter(role => role !== value));
  }

  emailChanged(value: string) {
    this.email.set(value);
    this.notFound.set('');
  }

  assign(invite = false) {
    const app = this.selectedApp();
    if (!app || !this.email().trim() || !this.roles().length || this.saving()) return;
    this.saving.set(true);
    this.notice.set(null);
    this.http.post<AssignResult>(api + '/assignments', {
      appId: app.id, email: this.email().trim(), roles: this.roles(), invite,
    }).subscribe({
      next: result => {
        this.saving.set(false);
        this.notFound.set('');
        const parts = [];
        if (result.invited) parts.push('Invitation sent to ' + result.user.email + '.');
        if (result.added.length) parts.push(result.user.name + ' now has ' + result.added.join(', ') + ' in ' + app.name + '.');
        if (result.unchanged.length) parts.push('Already had ' + result.unchanged.join(', ') + '.');
        this.notice.set({ message: parts.join(' ') + ' Changes apply the next time they sign in.', state: 'healthy' });
        this.email.set('');
        this.roles.set([]);
        this.load();
      },
      error: (error: HttpErrorResponse) => {
        this.saving.set(false);
        if (error.status === 404 && error.error?.code === 'user-not-found') {
          this.notFound.set(this.email().trim());
          return;
        }
        this.notice.set({ message: this.message(error, 'Access could not be added.'), state: 'unavailable' });
      },
    });
  }

  confirmRemove(app: ManagedApp, assignment: Assignment) {
    this.notice.set(null);
    this.removing.set({ app, assignment });
  }

  remove() {
    const pending = this.removing();
    if (!pending || this.saving()) return;
    this.saving.set(true);
    this.http.delete(api + '/assignments/' + pending.app.id + '/' + pending.assignment.id).subscribe({
      next: () => {
        this.saving.set(false);
        this.removing.set(null);
        const role = pending.assignment.role ?? 'default access';
        this.notice.set({ message: 'Removed ' + role + ' from ' + pending.assignment.name + ' in ' + pending.app.name + '.', state: 'healthy' });
        this.load();
      },
      error: (error: HttpErrorResponse) => {
        this.saving.set(false);
        this.removing.set(null);
        this.notice.set({ message: this.message(error, 'Access could not be removed.'), state: 'unavailable' });
      },
    });
  }

  describe(change: Change) {
    const app = this.appNames().get(change.appId) ?? 'an application';
    if (change.action === 'invited') return 'invited ' + change.person + ' to ' + app;
    const role = change.role ?? 'default access';
    return change.action === 'assigned'
      ? 'gave ' + change.person + ' ' + role + ' in ' + app
      : 'removed ' + role + ' from ' + change.person + ' in ' + app;
  }

  private message(error: HttpErrorResponse, fallback: string) {
    const message = error.error?.message;
    return typeof message === 'string' && message ? message : fallback;
  }
}
