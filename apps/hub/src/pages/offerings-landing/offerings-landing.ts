import { HttpClient } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';

type Entry = {
  label: string; text?: string; icon?: string; logo?: string; role?: string; pageUrl?: string;
  differentiators?: string[]; problems?: string[]; outcome?: string; financeLens?: string;
};
type Section = { id: string; heading: string; body?: string; bullets?: string[]; entries?: Entry[] };
type Offerings = {
  title: string;
  subtitle?: string;
  callToAction?: { label: string; destination: string };
  sections?: Section[];
};

// The rail lists the data and cloud platforms; the remaining applications are delivery tools.
const railSize = 6;
const stageInterval = 8000;
const practiceIcons = ['oracle-finance', 'data-platforms', 'ai-platforms', 'strategy-advisory'];

@Component({
  selector: 'ls-offerings-landing',
  templateUrl: './offerings-landing.html',
  styleUrl: './offerings-landing.css',
})
export class OfferingsLanding implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private timer?: ReturnType<typeof setInterval>;
  private held = false;

  readonly practiceIcons = practiceIcons;
  readonly content = signal<Offerings | null>(null);
  readonly failed = signal(false);
  readonly activeStage = signal(1);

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
      next: ({ article }) => {
        this.content.set(article);
        this.startStages();
      },
      error: () => this.failed.set(true),
    });
    this.destroyRef.onDestroy(() => clearInterval(this.timer));
  }

  holdStage(index: number) {
    this.held = true;
    this.activeStage.set(index);
  }

  releaseStage() {
    this.held = false;
  }

  private startStages() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    this.timer = setInterval(() => {
      const count = this.fde()?.entries?.length ?? 0;
      if (!this.held && count) this.activeStage.update(stage => (stage + 1) % count);
    }, stageInterval);
  }
}
