import { ManageAccess } from '../../manage-access/manage-access';
import { Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Meta } from '@angular/platform-browser';
import { clientLogoUrl, hasClientLogo } from '../../client-logo-assets';
import type { ClientLogo } from '../../client-sectors';

interface Section {
  title: string;
  body: string;
  id?: string;
  icon?: string;
  description?: string;
  decision?: string;
  banner?: string;
  footer?: string;
  footerIcon?: string;
  layout?: 'framework' | 'metrics' | 'pillars' | 'team';
  groups?: { title: string; items: string[]; entries?: { title: string; description?: string; icon?: string }[]; icon?: string; description?: string; id?: string; target?: string }[];
  people?: { title?: string; items: { name: string; role: string; description?: string }[] };
  clients?: { title?: string };
  roadmap?: Roadmap;
}

interface Roadmap {
  milestones?: { month: number; title: string }[];
  lanes: {
    title: string; description: string; icon: string;
    bars: { title: string; description: string; icon: string; category: 'backlog' | 'foundation' | 'modernisation' | 'innovation'; start: number; end: number; details?: string; activities?: string[]; outcomes?: string[] }[];
  }[];
}

interface Result {
  canManage?: boolean;
  canPublish?: boolean;
  workingPreviewFile?: string;
  contentVersion?: string | null;
  preview: boolean;
  proposals: { client: string; name: string; slug: string; title: string }[];
  content?: { summary: string; sections: Section[]; format?: 'discussion'; title?: string; subtitle?: string };
}

type Content = NonNullable<Result['content']>;

function isProposalContent(value: unknown): value is Content {
  const record = (input: unknown): input is Record<string, unknown> =>
    !!input && typeof input === 'object' && !Array.isArray(input);
  const optionalText = (input: unknown) => input === undefined || typeof input === 'string';
  const optionalTexts = (input: unknown) => input === undefined ||
    (Array.isArray(input) && input.every((item: unknown) => typeof item === 'string'));
  const anchor = (input: unknown) => input === undefined ||
    (typeof input === 'string' && /^[a-z][a-z0-9-]*$/.test(input));
  const month = (input: unknown): input is number =>
    typeof input === 'number' && Number.isInteger(input) && input >= 1 && input <= 12;
  const labelled = (input: unknown): input is Record<string, unknown> =>
    record(input) && typeof input.title === 'string' && typeof input.description === 'string' && typeof input.icon === 'string';
  const roadmap = (input: unknown) =>
    input === undefined || (record(input) &&
      (input.milestones === undefined || (Array.isArray(input.milestones) && input.milestones.every((milestone: unknown) =>
        record(milestone) && month(milestone.month) && typeof milestone.title === 'string'))) &&
      Array.isArray(input.lanes) && input.lanes.length > 0 && input.lanes.every((lane: unknown) =>
        labelled(lane) && Array.isArray(lane.bars) && lane.bars.length > 0 && lane.bars.every((bar: unknown) =>
          labelled(bar) && month(bar.start) && month(bar.end) && bar.start <= bar.end &&
          optionalText(bar.details) && optionalTexts(bar.activities) && optionalTexts(bar.outcomes) &&
          typeof bar.category === 'string' &&
          ['backlog', 'foundation', 'modernisation', 'innovation'].includes(bar.category))));
  const people = (input: unknown) =>
    input === undefined || (record(input) && optionalText(input.title) && Array.isArray(input.items) &&
      input.items.every((person: unknown) => record(person) && typeof person.name === 'string' &&
        typeof person.role === 'string' && optionalText(person.description)));
  const clients = (input: unknown) => input === undefined || (record(input) && optionalText(input.title));
  return record(value) && typeof value.summary === 'string' &&
    optionalText(value.title) && optionalText(value.subtitle) &&
    (value.format === undefined || value.format === 'discussion') &&
    Array.isArray(value.sections) && value.sections.every((section: unknown) =>
      record(section) && typeof section.title === 'string' && typeof section.body === 'string' &&
      anchor(section.id) && optionalText(section.icon) && optionalText(section.description) &&
      optionalText(section.decision) && optionalText(section.banner) && optionalText(section.footer) &&
      optionalText(section.footerIcon) && people(section.people) && clients(section.clients) &&
      roadmap(section.roadmap) &&
      (section.layout === undefined || (typeof section.layout === 'string' && ['framework', 'metrics', 'pillars', 'team'].includes(section.layout))) &&
      (section.layout !== 'pillars' || (Array.isArray(section.groups) && section.groups.length > 0 &&
        section.groups.every((group: unknown) => record(group) && typeof group.target === 'string' && anchor(group.target)))) &&
      (section.groups === undefined || (Array.isArray(section.groups) && section.groups.every((group: unknown) =>
        record(group) && typeof group.title === 'string' && Array.isArray(group.items) &&
        optionalText(group.icon) && optionalText(group.description) && anchor(group.id) && anchor(group.target) &&
        (group.entries === undefined || (Array.isArray(group.entries) && group.entries.every((entry: unknown) =>
          record(entry) && typeof entry.title === 'string' && optionalText(entry.description) && optionalText(entry.icon)))) &&
        group.items.every((item: unknown) => typeof item === 'string')))));
}

@Component({
  imports: [ManageAccess],
  selector: 'ls-proposals',
  templateUrl: './proposals.html',
  styleUrl: './proposals.css',
  host: { '(window:pageshow)': 'restore($event)', '(document:fullscreenchange)': 'syncFullscreen()' },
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
  readonly draft = signal<Content | null>(null);
  readonly localContent = signal<Content | null>(null);
  readonly clientLogos = signal<ClientLogo[]>([]);
  readonly fullscreen = signal(false);
  readonly selectedBar = signal<{ lane: Roadmap['lanes'][number]; bar: Roadmap['lanes'][number]['bars'][number] } | null>(null);
  readonly fullscreenSupported = document.fullscreenEnabled;
  readonly months = Array.from({ length: 12 }, (_, index) => index + 1);
  readonly workTypes = [
    { category: 'backlog', title: 'Backlog clearance' },
    { category: 'foundation', title: 'Strategic foundations' },
    { category: 'modernisation', title: 'Modernisation' },
    { category: 'innovation', title: 'Innovation & adoption' },
  ];
  private draftSelection = 0;
  private readonly previewStorageKey = 'limestreet:proposal-preview:' + this.path;

  private get canStorePreview() {
    return this.result()?.preview === true &&
      ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname) &&
      /^\/proposals\/[a-z0-9-]+\/[a-z0-9-]+$/.test(this.path);
  }

  constructor() {
    inject(Meta).updateTag({ name: 'robots', content: 'noindex,nofollow' });
    if (!/^\/proposals(\/[a-z0-9-]+){0,2}$/.test(this.path)) {
      this.status.set(404);
      return;
    }
    this.load();
    // The logos are the same public list shown on the landing page; the block stays hidden if they cannot load.
    this.http.get<ClientLogo[]>('/api/v1/client-logos').subscribe({
      next: clients => this.clientLogos.set(clients.filter(hasClientLogo)),
      error: () => {},
    });
  }

  readonly clientLogoUrl = clientLogoUrl;

  openBar(dialog: HTMLDialogElement, lane: Roadmap['lanes'][number], bar: Roadmap['lanes'][number]['bars'][number]) {
    this.selectedBar.set({ lane, bar });
    dialog.showModal();
  }

  closeOnBackdrop(event: MouseEvent, dialog: HTMLDialogElement) {
    if (event.target === dialog) dialog.close();
  }

  workTypeTitle(category: string) {
    return this.workTypes.find(type => type.category === category)?.title ?? category;
  }

  syncFullscreen() {
    this.fullscreen.set(!!document.fullscreenElement);
  }

  toggleFullscreen(element: HTMLElement) {
    const result = document.fullscreenElement ? document.exitFullscreen() : element.requestFullscreen();
    result.catch(() => {});
  }

  hideLogo(event: Event) {
    (event.target as HTMLElement).closest('li')?.setAttribute('hidden', '');
  }

  load() {
    this.http.get<Result>('/api/v1' + this.path).subscribe({
      next: result => {
        this.result.set(result);
        if (this.canStorePreview && result.workingPreviewFile) {
          this.fileName.set(result.workingPreviewFile);
          this.publishMessage.set('Workspace preview linked. It refreshes when the JSON file changes.');
        } else if (this.canStorePreview && result.content) {
          this.restoreLocalPreview();
        }
      },
      error: error => this.status.set(error.status || 503),
    });
  }

  roadmapRows(bars: Roadmap['lanes'][number]['bars']) {
    const ends: number[] = [];
    return bars.map(bar => {
      const available = ends.findIndex(end => end < bar.start);
      const row = available === -1 ? ends.length : available;
      ends[row] = bar.end;
      return row + 1;
    });
  }

  sectionId(section: Section, index: number) {
    return section.id || 'discussion-' + (index + 1);
  }

  headingParts(title: string) {
    const separator = ' — ';
    const index = title.indexOf(separator);
    return index === -1
      ? [title]
      : [title.slice(0, index), title.slice(index + separator.length)];
  }

  initials(name: string) {
    return name.split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0]).join('').toUpperCase();
  }

  openPublish(dialog: HTMLDialogElement, input: HTMLInputElement) {
    this.draftSelection++;
    this.publishMessage.set('');
    this.fileName.set('');
    this.draft.set(null);
    input.value = '';
    dialog.showModal();
  }

  clearPreview() {
    this.draftSelection++;
    if (!this.canStorePreview) return;
    try {
      localStorage.removeItem(this.previewStorageKey);
    } catch {
      this.publishMessage.set('The saved preview could not be cleared. Allow browser storage and try Reset preview again.');
      return;
    }
    this.localContent.set(null);
    const workingPreviewFile = this.result()?.workingPreviewFile;
    this.fileName.set(workingPreviewFile ?? '');
    this.publishMessage.set(workingPreviewFile
      ? 'Workspace preview restored. It refreshes when the JSON file changes.'
      : '');
  }

  private restoreLocalPreview() {
    let stored: string | null;
    try {
      stored = localStorage.getItem(this.previewStorageKey);
    } catch {
      this.publishMessage.set('Browser storage is unavailable. Allow local storage to keep previews after refreshing.');
      return;
    }
    if (stored === null) return;
    try {
      const saved: unknown = JSON.parse(stored);
      if (!saved || typeof saved !== 'object' || Array.isArray(saved) ||
          !('fileName' in saved) || typeof saved.fileName !== 'string' || !saved.fileName ||
          !('content' in saved) || !isProposalContent(saved.content) ||
          new TextEncoder().encode(JSON.stringify(saved.content)).length > 64 * 1024) {
        this.publishMessage.set('The saved local preview is invalid. Select your JSON file again.');
        return;
      }
      this.localContent.set(saved.content);
      this.fileName.set(saved.fileName);
      this.publishMessage.set('Saved local preview restored from this browser. Nothing was uploaded or published.');
    } catch {
      this.publishMessage.set('The saved local preview is invalid. Select your JSON file again.');
    }
  }

  async selectDraft(event: Event, local = false) {
    if (local && !this.canStorePreview) return;
    const selection = ++this.draftSelection;
    const file = (event.target as HTMLInputElement).files?.[0];
    this.draft.set(null);
    if (!local) this.fileName.set('');
    this.publishMessage.set('');
    if (!file) return;
    if (file.size > 64 * 1024) {
      this.publishMessage.set('Choose a JSON file smaller than 64 KB.');
      return;
    }
    try {
      const value: unknown = JSON.parse(await file.text());
      if (selection !== this.draftSelection) return;
      if (!isProposalContent(value)) {
        this.publishMessage.set('The selected file is not a valid proposal document. Check its summary, sections and groups.');
        return;
      }
      if (local) {
        this.localContent.set(value);
        try {
          localStorage.setItem(this.previewStorageKey, JSON.stringify({ fileName: file.name, content: value }));
          this.publishMessage.set('Local preview saved in this browser. It stays after refreshing until you select another file or reset it. Nothing was uploaded or published.');
        } catch {
          this.publishMessage.set('This preview could not be saved in browser storage. It is temporary; refreshing may restore an older file. Allow local storage and select the file again.');
        }
      } else {
        this.draft.set(value);
      }
      this.fileName.set(file.name);
    } catch (error) {
      if (selection !== this.draftSelection) return;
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
