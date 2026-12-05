import { Component, input } from '@angular/core';

@Component({
  selector: 'ls-page-heading',
  template: `
    <div class="page-heading">
      <div>
        @if (backUrl(); as url) {
          <a class="back-link" [href]="url"><span class="material-icons-outlined" aria-hidden="true">arrow_back</span>{{ backLabel() }}</a>
        }
        <h1><span>{{ heading() }}</span></h1>
        @if (description()) { <p>{{ description() }}</p> }
      </div>
      <ng-content />
    </div>
  `,
})
export class PageHeading {
  readonly heading = input.required<string>();
  readonly description = input('');
  readonly backUrl = input('');
  readonly backLabel = input('');
}
