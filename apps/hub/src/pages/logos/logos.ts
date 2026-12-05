import { Component, inject, viewChild } from '@angular/core';
import { ClientLogos } from '../../client-logos';
import { PageHeading } from '../../page-heading';
import { SessionStore } from '../../session';

@Component({
  selector: 'ls-logos-page',
  host: { class: 'hub-page' },
  imports: [ClientLogos, PageHeading],
  template: `
    <ls-page-heading heading="Client logos">
      @if (canManage()) {
        <button type="button" class="button text-button primary" (click)="manager()?.open()">
          <span class="material-icons-outlined" aria-hidden="true">add</span>Add company
        </button>
      }
    </ls-page-heading>
    @if (canManage()) {
      <ls-client-logos [workspace]="true" />
    } @else {
      <p role="status">You do not have permission to manage client logos.</p>
    }
  `,
})
export class LogosPage {
  readonly canManage = inject(SessionStore).canManageLogos;
  readonly manager = viewChild(ClientLogos);
}
