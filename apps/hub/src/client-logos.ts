import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, ElementRef, OnInit, inject, input, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Tooltip } from './tooltip';
import { clientSectors, type ClientLogo, type ClientSector } from './client-sectors';

type Session = { signedIn: boolean; permissions: string[] };
const api = '/api/v1/client-logos';

@Component({
  selector: 'ls-client-logos',
  imports: [FormsModule, Tooltip],
  templateUrl: './client-logos.html',
  styleUrl: './client-logos.css',
})
export class ClientLogos implements OnInit {
  readonly workspace = input(false);
  private readonly http = inject(HttpClient);
  readonly clients = signal<ClientLogo[]>([]);
  readonly canManage = signal(false);
  readonly connected = signal(false);
  readonly signInConfigured = signal<boolean | null>(null);
  readonly signInStatusFailed = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly candidates = signal<string[]>([]);
  readonly faviconCandidate = signal('');
  readonly connectionReturnError = signal('');
  readonly deleteConfirmId = signal('');
  readonly editorOpen = signal(false);

  readonly sectors = clientSectors;
  selectedId = '';
  name = '';
  website = '';
  sector: ClientSector = 'other';
  candidate = '';
  file?: File;
  faviconFile?: File;
  private readonly fileInput = viewChild<ElementRef<HTMLInputElement>>('logoFile');
  private readonly faviconFileInput = viewChild<ElementRef<HTMLInputElement>>('faviconFileInput');
  private readonly manager = viewChild<ElementRef<HTMLDialogElement>>('manager');

  ngOnInit() {
    this.load();
    const url = new URL(location.href);
    const failedConnection = url.searchParams.get('logoConnection') === 'failed';
    const connectedReturn = url.searchParams.get('logoConnection') === 'connected';
    if (failedConnection) {
      url.searchParams.delete('logoConnection');
      history.replaceState(history.state, '', url);
    }
    if (!this.workspace()) return;
    this.http.get<Session>('/api/v1/auth/session').subscribe({
      next: session => {
        this.canManage.set(this.workspace() && session.signedIn && session.permissions.includes('connector:manage'));
        if (this.canManage()) {
          if (failedConnection) this.connectionReturnError.set('Google Drive connection failed. Try connecting again.');
          this.connectionStatus(connectedReturn);
        }
      },
      error: () => this.notice.set('Could not check logo management access.'),
    });
  }

  load() {
    this.http.get<ClientLogo[]>(api).subscribe({
      next: clients => { this.clients.set(clients); this.error.set(''); },
      error: error => this.fail(error, 'Could not load client logos.'),
    });
  }

  connectionStatus(openConnectedReturn = false) {
    this.signInStatusFailed.set(false);
    this.http.get<{ connected: boolean; configured: boolean }>(api + '/connection/status').subscribe({
      next: status => {
        this.connected.set(status.connected);
        this.signInConfigured.set(status.configured);
        const url = new URL(location.href);
        if (openConnectedReturn && status.connected) {
          url.searchParams.delete('logoConnection');
          history.replaceState(history.state, '', url);
          this.editorOpen.set(true);
        } else if (openConnectedReturn && !status.connected) {
          url.searchParams.delete('logoConnection');
          history.replaceState(history.state, '', url);
          this.connectionReturnError.set('Google Drive is not connected. Try connecting again.');
        }
      },
      error: error => { this.signInStatusFailed.set(true); this.fail(error, 'Could not check the Google Drive connection.'); },
    });
  }

  open(client?: ClientLogo) {
    this.selectedId = client?.id ?? '';
    this.name = client?.name ?? '';
    this.website = client?.website ?? '';
    this.sector = client?.sector ?? 'other';
    this.file = undefined;
    this.candidate = '';
    this.faviconCandidate.set('');
    this.candidates.set([]);
    this.connectionReturnError.set('');

    this.error.set('');
    this.notice.set('');
    const faviconInput = this.faviconFileInput()?.nativeElement;
    if (faviconInput) faviconInput.value = '';
    this.editorOpen.set(true);
    this.manager()?.nativeElement.showModal();
  }

  closeEditor() {
    this.editorOpen.set(false);
    this.manager()?.nativeElement.close();
  }

  openSelection(id: string) {
    const client = this.clients().find(item => item.id === id);
    this.selectedId = client?.id ?? '';
    this.name = client?.name ?? '';
    this.website = client?.website ?? '';
    this.sector = client?.sector ?? 'other';
    this.candidate = '';
    this.faviconCandidate.set('');
    this.file = undefined;
    this.faviconFile = undefined;
    this.candidates.set([]);
    this.connectionReturnError.set('');

    const input = this.fileInput()?.nativeElement;
    if (input) input.value = '';
    const faviconInput = this.faviconFileInput()?.nativeElement;
    if (faviconInput) faviconInput.value = '';
    this.error.set('');
    this.notice.set('');
  }

  connect() {
    this.busy.set(true);
    this.error.set('');
    this.http.post<{ authorizationUrl: string }>(api + '/connection', {}).subscribe({
      next: result => window.location.assign(result.authorizationUrl),
      error: error => this.fail(error, 'Could not connect Google Drive.'),
    });
  }

  selectFile(event: Event) {
    this.file = (event.target as HTMLInputElement).files?.[0];
    this.candidate = '';
  }

  selectFavicon(event: Event) {
    this.faviconFile = (event.target as HTMLInputElement).files?.[0];
  }

  selectCandidate() {
    this.file = undefined;
    const input = this.fileInput()?.nativeElement;
    if (input) input.value = '';
  }

  websiteChanged() {
    this.candidate = '';
    this.faviconCandidate.set('');
    this.candidates.set([]);

  }

  imageFailed(event: Event) {
    if (event.target instanceof HTMLImageElement) event.target.hidden = true;
    this.notice.set('Some logos could not be loaded. Company names are shown instead.');
  }

  findCandidates() {
    this.busy.set(true);
    this.error.set('');
    this.candidates.set([]);
    this.candidate = '';
    this.faviconCandidate.set('');
    this.http.post<string[]>(api + '/candidates', { website: this.website }).subscribe({
      next: candidates => {
        this.candidates.set(candidates);
        const logo = candidates.find(url => !/favicon|google\.com\/s2\/favicons|\.ico(?:\?|$)/i.test(url));
        const favicon = candidates.find(url => /favicon|google\.com\/s2\/favicons|\.ico(?:\?|$)/i.test(url));
        this.candidate = logo ?? candidates[0] ?? '';
        this.faviconCandidate.set(favicon ?? '');
        this.busy.set(false);
        if (!candidates.length) this.notice.set('No usable logo found. Upload a PNG, JPEG or WebP instead.');
        else this.notice.set('Review the full logo and favicon before saving both.');
      },
      error: error => this.fail(error, 'Could not search the website.'),
    });
  }

  previewUrl(candidate: string) { return api + '/preview?url=' + encodeURIComponent(candidate); }
  logoUrl(client: ClientLogo) { return api + '/' + client.id + '/image'; }

  edit(client: ClientLogo) {
    this.open(client);
  }

  confirmDelete(client: ClientLogo) {
    this.deleteConfirmId.set(client.id);
  }

  cancelDelete() {
    this.deleteConfirmId.set('');
  }

  remove(client: ClientLogo) {
    if (this.deleteConfirmId() !== client.id) return;
    this.busy.set(true);
    this.error.set('');
    this.http.delete(api + '/' + encodeURIComponent(client.id)).subscribe({
      next: () => {
        this.busy.set(false);
        this.deleteConfirmId.set('');
        this.notice.set(client.name + ' removed.');
        this.load();
      },
      error: error => this.fail(error, 'Could not remove the company.'),
    });
  }

  async save() {
    this.busy.set(true);
    this.error.set('');
    this.notice.set('');
    let imageBase64: string | undefined;
    let faviconBase64: string | undefined;
    if (this.file) {
      if (this.file.size > 1_000_000) {
        this.fail(null, 'Choose an image smaller than 1 MB.');
        return;
      }
      try {
        const bytes = new Uint8Array(await this.file.arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
        imageBase64 = btoa(binary);
      } catch {
        this.fail(null, 'Could not read the selected image.');
        return;
      }
    }
    if (this.faviconFile) {
      if (this.faviconFile.size > 1_000_000) {
        this.fail(null, 'Choose a favicon smaller than 1 MB.');
        return;
      }
      try {
        const bytes = new Uint8Array(await this.faviconFile.arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
        faviconBase64 = btoa(binary);
      } catch {
        this.fail(null, 'Could not read the selected favicon.');
        return;
      }
    }
    this.http.post<ClientLogo>(api, {
      ...(this.selectedId ? { id: this.selectedId } : {}),
      name: this.name, website: this.website, sector: this.sector,
      ...(imageBase64 ? { imageBase64 } : {}),
      ...(faviconBase64 ? { faviconBase64 } : {}),
      ...(this.candidate ? { logoUrl: this.candidate } : {}),
      ...(this.faviconCandidate() ? { faviconUrl: this.faviconCandidate() } : {}),
    }).subscribe({
      next: () => { this.busy.set(false); this.editorOpen.set(false); this.manager()?.nativeElement.close(); this.notice.set('Company saved.'); this.load(); },
      error: error => this.fail(error, 'Could not save the company.'),
    });
  }

  private fail(error: HttpErrorResponse | null, fallback: string) {
    this.error.set(typeof error?.error?.message === 'string' ? error.error.message : fallback);
    this.busy.set(false);
  }
}
