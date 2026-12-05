import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { afterNextRender, Component, computed, ElementRef, inject, Injector, OnInit, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PageHeading } from '../../page-heading';
import { SessionStore } from '../../session';
import { Tooltip } from '../../tooltip';
import { type AppRecord, backendLabel, setupUrl } from './apps';

type ActionNotice = { message: string; state: 'healthy' | 'unavailable' };

@Component({
  selector: 'ls-catalogue-page',
  host: { class: 'hub-page' },
  imports: [FormsModule, PageHeading, Tooltip],
  templateUrl: './catalogue.html',
})
export class CataloguePage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly injector = inject(Injector);
  private readonly session = inject(SessionStore);
  private readonly registerDialog = viewChild<ElementRef<HTMLDialogElement>>('registerDialog');
  private readonly deleteDialog = viewChild<ElementRef<HTMLDialogElement>>('deleteDialog');
  readonly canRegister = this.session.canRegister;
  readonly apps = signal<AppRecord[]>([]);
  readonly query = signal(new URLSearchParams(window.location.search).get('q')?.slice(0, 120) ?? '');
  readonly backendFilter = signal<'' | 'backend' | 'static'>('');
  readonly visibleApps = computed(() => {
    const query = this.query().trim().toLowerCase();
    const filter = this.backendFilter();
    return this.apps().filter(app =>
      (!filter || app.backend === (filter === 'backend')) &&
      (app.name.toLowerCase().includes(query) || app.id.includes(query)),
    );
  });
  readonly loading = signal(true);
  readonly loadFailed = signal(false);
  readonly saving = signal(false);
  readonly registrationError = signal('');
  readonly catalogueNotice = signal<ActionNotice | null>(null);
  readonly pendingDelete = signal<AppRecord | null>(null);
  readonly deleting = signal(false);
  readonly deleteError = signal('');
  private idEdited = false;
  id = '';
  name = '';
  backend = true;
  readonly backendLabel = backendLabel;
  readonly setupUrl = setupUrl;

  ngOnInit() {
    this.load();
  }

  private refreshAccess(loadCatalogue = true) {
    this.apps.set([]);
    this.id = '';
    this.name = '';
    this.session.load(() => {
      if (loadCatalogue && this.session.canRead()) this.load();
    });
  }

  load() {
    this.loading.set(true);
    this.loadFailed.set(false);
    this.http.get<AppRecord[]>('/api/v1/apps').subscribe({
      next: apps => {
        this.apps.set(apps);
        this.loading.set(false);
      },
      error: (error: HttpErrorResponse) => {
        this.loading.set(false);
        this.loadFailed.set(true);
        if (error.status === 401 || error.status === 403) this.refreshAccess(false);
      },
    });
  }

  openRegistration() {
    if (!this.canRegister()) return;
    this.id = '';
    this.name = '';
    this.backend = true;
    this.idEdited = false;
    this.registrationError.set('');
    this.registerDialog()?.nativeElement.showModal();
  }

  holdWhileBusy(event: Event, busy: boolean) {
    if (busy) event.preventDefault();
  }

  closeRegistration() {
    if (!this.saving()) this.registerDialog()?.nativeElement.close();
  }

  nameChanged(name: string) {
    this.name = name;
    if (!this.idEdited) {
      this.id = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 63).replace(/-+$/, '');
    }
  }

  idChanged(id: string) {
    this.id = id;
    this.idEdited = !!id;
  }

  requestDelete(app: AppRecord) {
    if (!this.canRegister()) return;
    this.deleteError.set('');
    this.pendingDelete.set(app);
    afterNextRender(() => this.deleteDialog()?.nativeElement.showModal(), { injector: this.injector });
  }

  closeDelete() {
    if (!this.deleting()) this.deleteDialog()?.nativeElement.close();
  }

  confirmDelete() {
    const app = this.pendingDelete();
    if (!app || this.deleting() || !this.canRegister()) return;
    this.deleting.set(true);
    this.deleteError.set('');
    this.http.delete('/api/v1/apps/' + encodeURIComponent(app.id)).subscribe({
      next: () => this.removed(app),
      error: (error: HttpErrorResponse) => {
        this.deleting.set(false);
        if (error.status === 404) {
          this.deleteDialog()?.nativeElement.close();
          this.catalogueNotice.set({ message: app.name + ' was not found in the catalogue. The list has been refreshed.', state: 'unavailable' });
          this.load();
          return;
        }
        if (error.status === 401 || error.status === 403) {
          this.deleteDialog()?.nativeElement.close();
          this.catalogueNotice.set({ message: 'Your access changed. Check your permissions before retrying.', state: 'unavailable' });
          this.refreshAccess();
          return;
        }
        this.deleteError.set(app.name + ' could not be deleted. Check the catalogue and try again.');
      },
    });
  }

  private removed(app: AppRecord) {
    this.deleting.set(false);
    this.deleteDialog()?.nativeElement.close();
    this.apps.update(apps => apps.filter(item => item.id !== app.id));
    this.catalogueNotice.set({ message: app.name + ' was deleted.', state: 'healthy' });
  }

  create() {
    if (this.saving() || !this.canRegister()) return;
    this.saving.set(true);
    this.registrationError.set('');
    this.http.post<AppRecord>('/api/v1/apps', {
      id: this.id,
      name: this.name.trim(),
      backend: this.backend,
    }).subscribe({
      next: app => {
        this.saving.set(false);
        this.registerDialog()?.nativeElement.close();
        this.catalogueNotice.set({ message: app.name + ' was added.', state: 'healthy' });
        this.id = '';
        this.name = '';
        this.load();
      },
      error: (error: HttpErrorResponse) => {
        this.saving.set(false);
        if (error.status === 401 || error.status === 403) {
          this.registerDialog()?.nativeElement.close();
          this.catalogueNotice.set({ message: 'Your access changed. Check your permissions before retrying.', state: 'unavailable' });
          this.refreshAccess();
          return;
        }
        const message = error.status === 409
          ? 'This application ID is already registered.'
          : error.status === 400
            ? 'Check the application name, ID and backend.'
            : 'The application could not be added. Check the catalogue before retrying.';
        this.registrationError.set(message);
      },
    });
  }
}
