import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { afterNextRender, Component, ElementRef, inject, Injector, OnInit, signal, viewChild } from '@angular/core';
import { PageHeading } from '../../page-heading';
import { SessionStore } from '../../session';
import { Tooltip } from '../../tooltip';

type ReleaseStatus = { enabled: false } | {
  enabled: true;
  liveUrl: string;
  pointer: { current: string; previous: string | null } | null;
  previews: { commit: string; url: string; at: string }[];
  history: { id: string; at: string; current: string; previous: string | null; action: 'promote' | 'rollback' | 'pointer' }[];
};
type ReleaseChange = { action: 'promote' | 'rollback'; commit: string; expectedCurrent: string | null };
type ActionNotice = { message: string; state: 'healthy' | 'unavailable' };

@Component({
  selector: 'ls-releases-page',
  host: { class: 'hub-page' },
  imports: [DatePipe, PageHeading, Tooltip],
  templateUrl: './releases.html',
})
export class ReleasesPage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly injector = inject(Injector);
  private readonly session = inject(SessionStore);
  private readonly confirmation = viewChild<ElementRef<HTMLButtonElement>>('confirmRelease');
  private releaseTrigger: HTMLElement | null = null;
  readonly canPublish = this.session.canPublish;
  readonly releases = signal<ReleaseStatus | null>(null);
  readonly releasesFailed = signal(false);
  readonly releaseChange = signal<ReleaseChange | null>(null);
  readonly updatingRelease = signal(false);
  readonly releaseNotice = signal<ActionNotice | null>(null);

  ngOnInit() {
    this.loadReleases();
  }

  loadReleases() {
    this.releasesFailed.set(false);
    this.http.get<ReleaseStatus>('/api/v1/releases').subscribe({
      next: data => this.releases.set(data),
      error: (error: HttpErrorResponse) => {
        this.releasesFailed.set(true);
        if (error.status === 401 || error.status === 403) {
          this.releases.set(null);
          this.session.load();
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
}
