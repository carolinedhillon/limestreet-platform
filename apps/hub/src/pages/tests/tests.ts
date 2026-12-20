import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { SessionStore } from '../../session';

const suites = [
  { id: 'proposal', title: 'Proposal access', scope: 'Checks sign-in, client isolation and document access with simulated sessions and sample documents. Live Entra and Azure Storage are outside this run.' },
];
interface Case {
  title: string; area: string; status: string; duration: number;
  steps: string; expected: string; actual?: string; failure?: string; image?: string;
}
interface Report { environment: string; date: string; commit?: string; cases: Case[]; }

@Component({
  selector: 'ls-tests',
  host: { class: 'hub-page' },
  imports: [DatePipe],
  templateUrl: './tests.html',
  styleUrl: './tests.css',
})
export class TestsPage {
  private readonly http = inject(HttpClient);
  readonly allowed = inject(SessionStore).canManageAccess;
  readonly suites = suites;
  readonly id = inject(ActivatedRoute).snapshot.paramMap.get('suite');
  readonly suite = suites.find(item => item.id === this.id);
  readonly report = signal<Report | null>(null);
  readonly error = signal('');
  readonly filter = signal('All');
  readonly cases = computed(() => (this.report()?.cases ?? []).map(item => ({
    ...item, outcome: item.status === 'passed' ? 'Passed' : item.status === 'skipped' ? 'Skipped' : 'Failed',
  })));
  readonly totals = computed(() => ['All', 'Passed', 'Failed', 'Skipped'].map(label => ({
    label, count: this.cases().filter(c => label === 'All' || label === c.outcome).length,
  })));
  readonly visible = computed(() => this.cases().filter(c => this.filter() === 'All' || this.filter() === c.outcome));

  constructor() {
    if (this.allowed() && this.suite) this.load();
  }

  load() {
    this.error.set('');
    this.report.set(null);
    this.http.get<Report>('/api/v1/test-reports/' + this.id).subscribe({
      next: report => this.report.set(report),
      error: err => this.error.set(err.status === 404 ? 'No report has been published for this suite yet.'
        : err.status === 403 ? 'Administrator access required.' : 'Unable to load this report. Please try again.'),
    });
  }
}
