import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal } from '@angular/core';

type Entry = {
  label: string; text?: string; icon?: string; logo?: string; role?: string; pageUrl?: string;
  differentiators?: string[]; problems?: string[]; outcome?: string; financeLens?: string;
};
type Section = {
  id: string; heading: string; body?: string; bullets?: string[]; entries?: Entry[];
  disciplines?: { label: string; text: string }[];
};
type Offerings = {
  title: string;
  subtitle?: string;
  callToAction?: { label: string; destination: string };
  sections?: Section[];
};

// The rail lists the data and cloud platforms; the remaining applications are delivery tools.
const railSize = 6;
const practiceIcons = ['oracle-finance', 'data-platforms', 'ai-platforms', 'strategy-advisory'];
const skillIcons = ['finance', 'oracle', 'data-engineering', 'benchmarking', 'ai-tooling'];

// Marks drawn in each funnel stage, in order: hypotheses, tests, verdicts, deployed tools, team adoption.
const open = Array<string>(9).fill('open');
const tested = Array<string>(9).fill('tested');
const verdicts = [...Array(3).fill('dropped'), ...Array(3).fill('proved'), ...Array(3).fill('dropped')];
const tools = Array<string>(3).fill('tool');
const adopted = [...Array(3).fill('team'), ...tools, ...Array(3).fill('team')];
const stageMarks = [open, tested, verdicts, tools, adopted];

@Component({
  selector: 'ls-offerings-landing',
  templateUrl: './offerings-landing.html',
  styleUrl: './offerings-landing.css',
})
export class OfferingsLanding implements OnInit {
  private readonly http = inject(HttpClient);

  readonly practiceIcons = practiceIcons;
  readonly skillIcons = skillIcons;
  readonly stageMarks = stageMarks;
  readonly content = signal<Offerings | null>(null);
  readonly failed = signal(false);

  private readonly section = (id: string) => computed(() => this.content()?.sections?.find(section => section.id === id));
  readonly practices = computed(() => this.section('offerings')()?.entries ?? []);
  readonly fde = this.section('fde');
  readonly applications = computed(() => this.section('applications')()?.entries ?? []);
  readonly platforms = computed(() => this.applications().slice(0, railSize));
  readonly tools = computed(() => this.applications().slice(railSize));
  readonly products = this.section('products');
  readonly team = this.section('team');
  readonly alliances = this.section('alliances');
  readonly contactUrl = computed(() => {
    const destination = this.content()?.callToAction?.destination ?? '';
    return /^(mailto:|https:\/\/)/.test(destination) ? destination : null;
  });

  ngOnInit() {
    this.http.get<{ article: Offerings }>('/api/v1/drive/articles/offerings').subscribe({
      next: ({ article }) => this.content.set(article),
      error: () => this.failed.set(true),
    });
  }
}
