import { Component, inject, input, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';

interface Person { name: string; email: string; }
interface Assignment extends Person { id?: string; type: string; direct: boolean; role: string; }

@Component({
  selector: 'ls-manage-access',
  imports: [FormsModule],
  templateUrl: './manage-access.html',
  styleUrl: './manage-access.css',
})
export class ManageAccess {
  readonly endpoint = input.required<string>();
  readonly resource = input.required<string>();
  readonly preview = input(false);
  readonly rows = signal<Assignment[]>([]);
  readonly matches = signal<Person[]>([]);
  readonly message = signal('');
  readonly busy = signal(false);
  readonly invite = signal('');
  readonly removing = signal<Assignment | null>(null);
  readonly fallback = signal('');
  private readonly http = inject(HttpClient);
  term = '';

  open(dialog: HTMLDialogElement) {
    this.reset();
    this.rows.set([]);
    this.fallback.set('');
    dialog.showModal();
    this.load();
  }

  reset() {
    this.message.set('');
    this.invite.set('');
    this.removing.set(null);
    this.matches.set([]);
    this.term = '';
  }

  fail(error: HttpErrorResponse) {
    this.busy.set(false);
    this.message.set(error.status === 401 ? 'Your session expired. Sign in again.'
      : error.error?.message || 'Unable to verify access. Close and reopen to check the latest assignments.');
  }

  load() {
    this.busy.set(true);
    this.http.get<Assignment[]>(this.endpoint()).subscribe({
      next: rows => { this.rows.set(rows); this.busy.set(false); },
      error: error => this.fail(error),
    });
  }

  submit() {
    const term = this.term.trim();
    if (this.busy() || !term) return;
    if (term.includes('@')) return this.add(term);
    if (term.length < 3) return this.message.set('Enter at least three characters.');
    this.busy.set(true);
    this.http.get<Person[]>(this.endpoint() + '/people', { params: { q: term } }).subscribe({
      next: people => {
        this.busy.set(false);
        this.matches.set(people);
        this.message.set(people.length ? 'Choose a person to add as a viewer.' : 'No matches. Enter an email to invite someone.');
      },
      error: error => this.fail(error),
    });
  }

  add(email: string, invite = false) {
    this.busy.set(true);
    this.message.set('');
    this.http.post<{ added: boolean; invited?: boolean }>(this.endpoint(), { email, invite }).subscribe({
      next: result => {
        this.reset();
        this.message.set(!result.added ? 'This person already has access.' : result.invited && !this.preview()
          ? 'Invitation sent and viewer access granted.' : 'Viewer access granted.');
        this.load();
      },
      error: error => {
        if (error.error?.code !== 'user-not-found') return this.fail(error);
        this.busy.set(false);
        this.invite.set(email);
      },
    });
  }

  remove(row: Assignment) {
    this.busy.set(true);
    this.http.delete(this.endpoint() + '/' + encodeURIComponent(row.id!)).subscribe({
      next: () => {
        this.reset();
        this.message.set('Direct access removed. Other grants and existing sessions may still allow access.');
        this.load();
      },
      error: error => this.fail(error),
    });
  }

  async copy() {
    const url = location.origin + location.pathname;
    try {
      await navigator.clipboard.writeText(url);
      this.message.set('Link copied. Recipients still need access.');
    } catch { this.fallback.set(url); }
  }
}
