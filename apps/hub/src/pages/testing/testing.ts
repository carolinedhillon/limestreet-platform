import { DatePipe } from '@angular/common';
import { afterNextRender, Component, computed, inject, Injector, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Tooltip } from '../../tooltip';
import { summarizeTests, testGroups, testSnapshot, testStatusIcons, type TestCase, type TestStatus } from './testing-cases';

@Component({
  selector: 'ls-testing-page',
  host: { class: 'hub-page' },
  imports: [DatePipe, FormsModule, Tooltip],
  templateUrl: './testing.html',
})
export class TestingPage {
  private readonly injector = inject(Injector);
  readonly testSnapshot = testSnapshot;
  readonly testStatusFilter = signal<TestStatus | ''>('');
  readonly testStatusIcons = testStatusIcons;
  readonly selectedTestCase = signal<TestCase | null>(null);
  readonly testSummary = summarizeTests(testSnapshot.cases);
  readonly visibleTestGroups = computed(() => {
    const status = this.testStatusFilter();
    return testGroups.map(group => ({
      ...group,
      visibleCases: status ? group.cases.filter(testCase => testCase.status === status) : group.cases,
    })).filter(group => group.visibleCases.length > 0);
  });

  openTestCase(testCase: TestCase, dialog: HTMLDialogElement, trigger: HTMLButtonElement) {
    trigger.focus({ preventScroll: true });
    this.selectedTestCase.set(testCase);
    afterNextRender(() => dialog.showModal(), { injector: this.injector });
  }
}
