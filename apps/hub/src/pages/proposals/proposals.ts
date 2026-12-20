import { ManageAccess } from '../../manage-access/manage-access';
import { Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Meta } from '@angular/platform-browser';

interface Section {
  title: string;
  body: string;
  decision?: string;
  banner?: string;
  footer?: string;
  layout?: 'framework' | 'metrics';
  groups?: { title: string; items: string[] }[];
}

interface Result {
  canManage?: boolean;
  canPublish?: boolean;
  contentVersion?: string | null;
  preview: boolean;
  proposals: { client: string; name: string; slug: string; title: string }[];
  content?: { summary: string; sections: Section[]; format?: 'discussion'; title?: string; subtitle?: string };
}

@Component({
  imports: [ManageAccess],
  selector: 'ls-proposals',
  templateUrl: './proposals.html',
  styleUrl: './proposals.css',
  host: { '(window:pageshow)': 'restore($event)' },
})
export class Proposals {
  private readonly http = inject(HttpClient);
  readonly path = location.pathname.replace(/\/$/, '');
  readonly login = '/api/v1/auth/login?returnTo=' + encodeURIComponent(this.path);
  readonly result = signal<Result | null>(null);
  readonly status = signal(0);
  readonly logoutFailed = signal(false);
  readonly publishBusy = signal(false);
  readonly publishMessage = signal('');
  readonly fileName = signal('');
  readonly draft = signal<unknown>(null);

  constructor() {
    inject(Meta).updateTag({ name: 'robots', content: 'noindex,nofollow' });
    if (!/^\/proposals(\/[a-z0-9-]+){0,2}$/.test(this.path)) {
      this.status.set(404);
      return;
    }
    this.load();
  }

  load() {
    this.http.get<Result>('/api/v1' + this.path).subscribe({
      next: result => this.result.set(result),
      error: error => this.status.set(error.status || 503),
    });
  }

  openPublish(dialog: HTMLDialogElement, input: HTMLInputElement) {
    this.publishMessage.set('');
    this.fileName.set('');
    this.draft.set(null);
    input.value = '';
    dialog.showModal();
  }

  async selectDraft(event: Event) {
    const file = (event.target as HTMLInputElement).files?.[0];
    this.draft.set(null);
    this.fileName.set('');
    this.publishMessage.set('');
    if (!file) return;
    if (file.size > 64 * 1024) {
      this.publishMessage.set('Choose a JSON file smaller than 64 KB.');
      return;
    }
    try {
      const value: unknown = JSON.parse(await file.text());
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new SyntaxError();
      this.draft.set(value);
      this.fileName.set(file.name);
    } catch (error) {
      this.publishMessage.set(error instanceof SyntaxError
        ? 'The selected file is not valid JSON.' : 'The selected file could not be read. Choose it again.');
    }
  }

  publish(dialog: HTMLDialogElement) {
    const data = this.result();
    if (!data || data.preview || !data.canPublish || this.draft() === null || this.publishBusy()) return;
    this.publishBusy.set(true);
    this.publishMessage.set('');
    this.http.post('/api/v1' + this.path + '/publish', { content: this.draft(), version: data.contentVersion }).subscribe({
      next: () => {
        this.publishBusy.set(false);
        this.draft.set(null);
        dialog.close();
        this.publishMessage.set('Proposal published. Assigned readers can now see it.');
        this.load();
      },
      error: error => {
        this.publishBusy.set(false);
        this.publishMessage.set(error.status === 409 ? 'The proposal changed. Close this window and reload before publishing.'
          : error.status === 401 ? 'Your session expired. Sign in again.'
          : error.status === 400 ? 'The selected file is not a valid proposal document or is too large.'
          : 'Publishing failed. Check your access and storage configuration, then try again.');
      },
    });
  }

  restore(event: PageTransitionEvent) {
    if (event.persisted) location.reload();
  }

  logout() {
    this.http.post('/api/v1/auth/logout', null).subscribe({
      next: () => location.replace('/proposals'),
      error: () => this.logoutFailed.set(true),
    });
  }
}
