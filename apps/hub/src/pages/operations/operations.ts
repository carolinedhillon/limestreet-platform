import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { PageHeading } from '../../page-heading';
import { SessionStore } from '../../session';
import { Tooltip } from '../../tooltip';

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

type DriveCheck = {
  checkedAt: string;
  serviceAccount: string | null;
  folderName: string;
  canEdit: boolean;
  canAddChildren: boolean;
  sharedDrive: boolean;
};

@Component({
  selector: 'ls-operations',
  host: { class: 'hub-page' },
  imports: [DatePipe, PageHeading, Tooltip],
  templateUrl: './operations.html',
})
export class Operations implements OnInit {
  private readonly http = inject(HttpClient);
  readonly canRead = inject(SessionStore).canRead;
  readonly canManageDrive = inject(SessionStore).canRegister;
  readonly ping = signal<{ status: Health; checkedAt: Date } | null>(null);
  readonly pingLoading = signal(false);
  readonly details = signal<OperationsStatus | null>(null);
  readonly detailsLoading = signal(false);
  readonly detailsError = signal('');
  readonly drive = signal<DriveCheck | null>(null);
  readonly driveLoading = signal(false);
  readonly driveError = signal('');

  ngOnInit() {
    this.refresh();
  }

  refresh() {
    this.checkApi();
    if (this.canRead()) this.checkDetails();
    if (this.canManageDrive()) this.testDrive();
  }

  testDrive() {
    if (this.driveLoading()) return;
    this.driveLoading.set(true);
    this.driveError.set('');
    this.http.post<DriveCheck>('/api/v1/operations/drive-test', {}, { timeout: 15000 }).subscribe({
      next: data => {
        this.drive.set(data);
        this.driveLoading.set(false);
      },
      error: (error: HttpErrorResponse) => {
        this.drive.set(null);
        this.driveLoading.set(false);
        this.driveError.set(typeof error.error?.message === 'string' && error.status < 500
          ? error.error.message
          : 'The Google Drive check could not run. Check the Control API, then test again.');
      },
    });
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
