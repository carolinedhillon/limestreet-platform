import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import type { Permission } from './pages/registry';

export type Session = {
  mode: 'local' | 'oidc';
  environment: 'local' | 'production';
  signedIn: boolean;
  displayName?: string;
  permissions: Permission[];
};

@Injectable({ providedIn: 'root' })
export class SessionStore {
  private readonly http = inject(HttpClient);
  readonly session = signal<Session | null>(null);
  readonly failed = signal(false);
  readonly canRead = computed(() => this.can('catalogue:read') && !!this.session()?.signedIn);
  readonly canRegister = computed(() => this.can('catalogue:register'));
  readonly canPublish = computed(() => this.can('release:publish'));
  readonly canManageLogos = computed(() => this.can('connector:manage'));
  readonly canManageAccess = computed(() => this.can('access:manage'));

  can(permission: Permission) {
    return this.session()?.permissions.includes(permission) ?? false;
  }

  // Keeps the current session until the new one arrives, so open pages stay mounted instead of reloading in a loop.
  load(then?: () => void) {
    this.failed.set(false);
    this.http.get<Session>('/api/v1/auth/session').subscribe({
      next: session => {
        this.session.set(session);
        then?.();
      },
      error: () => this.failed.set(true),
    });
  }
}
