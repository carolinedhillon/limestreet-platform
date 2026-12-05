import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, ElementRef, OnInit, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';

type DriveFile = { id: string; name: string; mimeType: string; modifiedTime?: string; webViewLink?: string };
type FilePage = { files: DriveFile[]; nextPageToken?: string };

const api = '/api/v1/drive';

@Component({
  selector: 'ls-drive',
  imports: [DatePipe, FormsModule],
  templateUrl: './drive.html',
  styles: [`
    form { display: grid; gap: 1rem; max-width: 36rem; }
    section > h2 { margin-bottom: .85rem; }
    section > p { margin-bottom: .5rem; }
    .drive-field label { margin: 0 0 .25rem; }
    .drive-field small, form > small { color: var(--muted); margin: .35rem 0 0; }
    .drive-feedback:empty { display: none; }
    .drive-success { color: var(--status-positive); }
    input[type="file"] { min-width: 0; }
    input::file-selector-button {
      border: 0;
      border-radius: .25rem;
      padding: .35rem .55rem;
      margin-inline-end: .55rem;
      background: var(--paper);
      color: var(--ink);
      font: inherit;
      cursor: pointer;
    }
    label { display: grid; gap: .25rem; }
    input { width: 100%; }
    .drive-actions .button, .drive-retry { width: auto; padding-inline: .75rem; margin: 0; }
    .drive-actions { display: flex; flex-wrap: wrap; gap: .75rem; }
    .drive-files { padding-inline-start: 1.5rem; overflow-wrap: anywhere; }
    .drive-files li { margin-block: .75rem; }
    code { overflow-wrap: anywhere; }
  `],
})
export class Drive implements OnInit {
  private readonly http = inject(HttpClient);
  readonly redirectUri = window.location.origin + api + '/callback';
  readonly connected = signal<boolean | null>(null);
  readonly localSetup = signal(false);
  private readonly serviceKey = viewChild<ElementRef<HTMLInputElement>>('serviceKey');
  readonly connectionNotice = signal('');
  baseFolder = '';
  private keyFile?: File;
  readonly managed = signal(false);
  readonly configuring = signal(false);
  readonly busy = signal(false);
  readonly error = signal(new URLSearchParams(window.location.search).get('connection') === 'failed'
    ? 'Google Drive could not be connected. Check the OAuth settings and try again.' : '');
  readonly files = signal<DriveFile[]>([]);
  readonly nextPage = signal<string | undefined>(undefined);
  readonly loaded = signal(false);
  clientId = '';
  clientSecret = '';

  ngOnInit() {
    this.loadConnection();
  }

  loadConnection() {
    this.busy.set(true);
    this.http.get<{ connected: boolean; managed?: boolean; localSetup?: boolean; folderId?: string }>(api + '/connection').subscribe({
      next: state => {
        this.connected.set(state.connected);
        this.managed.set(state.managed === true);
        this.localSetup.set(state.localSetup === true);
        this.baseFolder = state.folderId ?? '';
        this.busy.set(false);
        if (state.connected && !state.managed) this.loadFiles(undefined, true);
      },
      error: error => this.fail(error, 'Could not check the Drive connection.'),
    });
  }

  selectKey(event: Event) {
    this.keyFile = (event.target as HTMLInputElement).files?.[0];
    this.connectionNotice.set('');
  }

  async checkFolder(save: boolean) {
    this.error.set('');
    this.connectionNotice.set('');
    this.busy.set(true);
    if (this.keyFile && this.keyFile.size > 32_768) {
      this.fail(null, 'Choose a service account JSON file smaller than 32 KB.');
      return;
    }
    let keyJson: string | undefined;
    try {
      keyJson = await this.keyFile?.text();
    } catch {
      this.fail(null, 'Could not read the selected key file.');
      return;
    }
    this.http.post<{ folderName: string }>(api + '/managed-connection', {
      folder: this.baseFolder, keyJson, save,
    }).subscribe({
      next: result => {
        this.connectionNotice.set(save
          ? `Connection saved for ${result.folderName}.`
          : `Key valid and folder readable: ${result.folderName}.`);
        this.busy.set(false);
        if (save) {
          this.keyFile = undefined;
          const keyInput = this.serviceKey()?.nativeElement;
          if (keyInput) keyInput.value = '';
          this.loadConnection();
        }
      },
      error: error => this.fail(error, 'Could not validate the Drive connection.'),
    });
  }

  connect() {
    this.busy.set(true);
    this.error.set('');
    this.http.post<{ authorizationUrl: string }>(api + '/connection', {
      clientId: this.clientId.trim(), clientSecret: this.clientSecret.trim(),
    }).subscribe({
      next: result => {
        this.clientSecret = '';
        window.location.assign(result.authorizationUrl);
      },
      error: error => {
        this.clientSecret = '';
        this.fail(error, 'Could not start Google authorization.');
      },
    });
  }

  disconnect() {
    this.busy.set(true);
    this.error.set('');
    this.http.delete(api + '/connection').subscribe({
      next: () => {
        this.connected.set(false);
        this.configuring.set(false);
        this.files.set([]);
        this.nextPage.set(undefined);
        this.loaded.set(false);
        this.clientId = '';
        this.clientSecret = '';
        this.busy.set(false);
      },
      error: error => this.fail(error, 'Could not disconnect Google Drive.'),
    });
  }

  loadFiles(pageToken?: string, preserveError = false) {
    this.busy.set(true);
    if (!preserveError) this.error.set('');
    this.http.get<FilePage>(api + '/files', { params: pageToken ? { pageToken } : {} }).subscribe({
      next: page => {
        if (pageToken) {
          const previous = this.files();
          const ids = new Set(previous.map(file => file.id));
          this.files.set([...previous, ...page.files.filter(file => !ids.has(file.id))]);
        } else {
          this.files.set(page.files);
        }
        this.nextPage.set(page.nextPageToken);
        this.loaded.set(true);
        this.busy.set(false);
      },
      error: error => this.fail(error, 'Could not load Google Drive files.'),
    });
  }

  private fail(error: HttpErrorResponse | null, fallback: string) {
    this.error.set(typeof error?.error?.message === 'string' ? error.error.message : fallback);
    this.busy.set(false);
  }
}
