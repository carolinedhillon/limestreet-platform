import { Component, OnInit, inject, signal } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpErrorResponse, provideHttpClient } from '@angular/common/http';

type Profile = 'experience' | 'business' | 'intelligent';
type AppRecord = { id: string; name: string; profile: Profile };

@Component({
  selector: 'ls-root',
  imports: [FormsModule],
  templateUrl: './hub.html',
})
class Hub implements OnInit {
  private readonly http = inject(HttpClient);
  readonly apps = signal<AppRecord[]>([]);
  readonly loading = signal(true);
  readonly loadFailed = signal(false);
  readonly saving = signal(false);
  readonly status = signal('');
  id = '';
  name = '';
  profile: Profile = 'experience';

  ngOnInit() {
    this.load();
  }

  load() {
    this.loading.set(true);
    this.loadFailed.set(false);
    this.http.get<AppRecord[]>('/api/v1/apps').subscribe({
      next: apps => {
        this.apps.set(apps);
        this.loading.set(false);
      },
      error: () => {
        this.loadFailed.set(true);
        this.loading.set(false);
      },
    });
  }

  create() {
    if (this.saving()) return;
    this.saving.set(true);
    this.status.set('');
    this.http.post<AppRecord>('/api/v1/apps', {
      id: this.id,
      name: this.name.trim(),
      profile: this.profile,
    }).subscribe({
      next: app => {
        this.saving.set(false);
        this.status.set(app.name + ' was registered.');
        this.id = '';
        this.name = '';
        this.load();
      },
      error: (error: HttpErrorResponse) => {
        this.saving.set(false);
        this.status.set(error.status === 409
          ? 'This application ID is already registered.'
          : error.status === 400
            ? 'Check the application name, ID and profile.'
            : 'Registration could not be completed. Check the catalogue before retrying.');
      },
    });
  }
}

void bootstrapApplication(Hub, { providers: [provideHttpClient()] });
