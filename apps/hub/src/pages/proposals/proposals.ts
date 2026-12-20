import { ManageAccess } from '../../manage-access/manage-access';
import { Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Meta } from '@angular/platform-browser';

interface Result {
  canManage?: boolean;
  preview: boolean;
  proposals: { client: string; name: string; slug: string; title: string }[];
  content?: { summary: string; sections: { title: string; body: string }[] };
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

  constructor() {
    inject(Meta).updateTag({ name: 'robots', content: 'noindex,nofollow' });
    if (!/^\/proposals(\/[a-z0-9-]+){0,2}$/.test(this.path)) {
      this.status.set(404);
      return;
    }
    this.http.get<Result>('/api/v1' + this.path).subscribe({
      next: result => this.result.set(result),
      error: error => this.status.set(error.status || 503),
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
