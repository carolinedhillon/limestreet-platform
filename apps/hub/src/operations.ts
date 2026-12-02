import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, inject, input, OnChanges, OnInit, SimpleChanges, signal } from '@angular/core';
import { Tooltip } from './tooltip';

type Health = 'healthy' | 'unavailable';
type OperationsStatus = {
  checkedAt: string;
  authMode: 'local' | 'oidc';
  registry: Health;
  releaseStorage: { status: Health | 'disabled'; live: { commit: string; at: string } | null };
  deployment: {
    kind: 'checkout' | 'artifact' | 'unknown';
    commit: string | null;
    dirty: boolean | null;
    builtAt: string | null;
    startedAt: string;
    revision: string | null;
    deployedAt: string | null;
  };
};

@Component({
  selector: 'ls-operations',
  imports: [DatePipe, Tooltip],
  templateUrl: './operations.html',
})
export class Operations implements OnChanges, OnInit {
  private readonly http = inject(HttpClient);
  readonly canRead = input.required<boolean>();
  readonly ping = signal<{ status: Health; checkedAt: Date } | null>(null);
  readonly pingLoading = signal(false);
  readonly details = signal<OperationsStatus | null>(null);
  readonly detailsLoading = signal(false);
  readonly detailsError = signal('');

  ngOnInit() {
    this.checkApi();
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['canRead'] && this.canRead()) this.checkDetails();
  }

  refresh() {
    this.checkApi();
    if (this.canRead()) this.checkDetails();
  }

  private checkApi() {
    if (this.pingLoading()) return;
    this.pingLoading.set(true);
    this.http.get<{ status: string }>('/api/v1/health', { timeout: 5000 }).subscribe({
      next: data => this.finishPing(data?.status === 'ok' ? 'healthy' : 'unavailable'),
      error: () => this.finishPing('unavailable'),
    });
  }

  private finishPing(status: Health) {
    this.ping.set({ status, checkedAt: new Date() });
    this.pingLoading.set(false);
  }

  private checkDetails() {
    if (this.detailsLoading()) return;
    this.detailsLoading.set(true);
    this.detailsError.set('');
    this.http.get<OperationsStatus>('/api/v1/operations', { timeout: 15000 }).subscribe({
      next: data => {
        this.details.set(data);
        this.detailsLoading.set(false);
      },
      error: (error: HttpErrorResponse) => {
        this.details.set(null);
        this.detailsLoading.set(false);
        this.detailsError.set(error.status === 401 || error.status === 403
          ? 'Sign in again to check protected services.'
          : 'Service checks and deployment details are unavailable. Check the Control API, then refresh.');
      },
    });
  }
}
