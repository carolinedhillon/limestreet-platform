import { Directive, input, signal } from '@angular/core';

@Directive({
  selector: '[hubTooltip]',
  host: {
    '[attr.aria-label]': 'label()',
    '[attr.data-tooltip]': 'dismissed() ? null : label()',
    '(keydown.escape)': 'dismissed.set(true)',
    '(pointerleave)': 'dismissed.set(false)',
    '(blur)': 'dismissed.set(false)',
  },
})
export class Tooltip {
  readonly label = input.required<string>({ alias: 'hubTooltip' });
  readonly dismissed = signal(false);
}
