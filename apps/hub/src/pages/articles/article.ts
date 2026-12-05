import { NgTemplateOutlet } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { afterNextRender, Component, computed, DestroyRef, inject, Injector, input, OnInit, signal } from '@angular/core';
import { ClientLogos } from '../../client-logos';

type ArticleContent = {
  title: string;
  titleHidden?: boolean;
  subtitle?: string;
  sections?: {
    id: string;
    heading: string;
    headingHidden?: boolean;
    icon?: string;
    body?: string;
    bullets?: string[];
    sources?: { label: string; url: string }[];
    layout?: 'columns';
    columns?: number;
    entries?: { label: string; text: string; icon?: string; differentiators?: string[]; differentiator?: string }[];
  }[];
  illustrative_response?: string;
  core_message?: string;
  scenario?: {
    context?: string;
    time?: string;
    issue?: string;
    user_question?: string;
    illustrative_findings?: Record<string, string>;
  };
  evidence_paths?: {
    name: string;
    components?: string[];
    data?: string[];
    source_material?: string[];
    retrieval?: string;
    useful_metadata?: string[];
    example_relationships?: string[];
    ontology_definitions?: string[];
    result?: string;
  }[];
  investigation_steps?: { name: string; component?: string; action?: string; technical_detail?: string; output?: string }[];
  modern_ai_toolkit?: { name: string; full_name?: string; role?: string; insurance_finance_example?: string; does_not?: string; search_methods?: string[] }[];
  controls_and_design_principles?: string[];
  pyramid_summary?: { main_point?: string; supporting_points?: string[] };
};

type SectionLink = { id: string; label: string };
type ContentsEntry = SectionLink & { children: SectionLink[] };

@Component({
  selector: 'ls-article',
  imports: [NgTemplateOutlet, ClientLogos],
  templateUrl: './article.html',
  styleUrl: './article.css',
})
export class Article implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  readonly slug = input<string | null | undefined>(null);
  readonly articles = signal<{ slug: string; title: string }[] | null>(null);
  readonly content = signal<ArticleContent | null>(null);
  readonly sourceUrl = signal('');
  readonly error = signal('');
  readonly activeSection = signal('');
  readonly contents = computed(() => {
    const article = this.content();
    const entries: ContentsEntry[] = [];
    if (!article || this.slug() === 'offerings') return entries;
    for (const section of article.sections ?? []) {
      entries.push({ id: 'section-' + section.id, label: section.heading, children: [] });
    }

    if (article.modern_ai_toolkit?.length) {
      entries.push({ id: 'toolkit', label: 'Key AI concepts', children: [] });
    }
    const caseLinks: SectionLink[] = [];
    if (article.illustrative_response) caseLinks.push({ id: 'answer', label: 'The answer' });
    if (article.evidence_paths?.length) {
      if (this.slug() === 'month-end-close-ai-explainer') {
        caseLinks.push({ id: 'investigation-map', label: 'How the investigation works' });
      }
      caseLinks.push({ id: 'evidence', label: 'Evidence paths' });
    }
    if (article.investigation_steps?.length) caseLinks.push({ id: 'steps', label: 'Investigation steps' });
    if (article.controls_and_design_principles?.length) caseLinks.push({ id: 'controls', label: 'Close controls' });

    if (article.scenario) {
      entries.push({ id: 'scenario', label: 'Worked example', children: caseLinks });
    } else {
      entries.push(...caseLinks.map(link => ({ ...link, children: [] })));
    }
    if (article.pyramid_summary?.main_point || article.pyramid_summary?.supporting_points?.length) {
      entries.push({ id: 'summary', label: 'Summary', children: [] });
    }
    return entries;
  });
  readonly findings = [
    { key: 'total_movement', label: 'Total movement' },
    { key: 'reserve_adjustment', label: 'Reserve adjustment' },
    { key: 'routine_claims_activity', label: 'Routine claims activity' },
    { key: 'close_status', label: 'Close status' },
  ];

  ngOnInit() {
    this.load();
  }

  sectionUrl(id: string) {
    return window.location.pathname + '#' + id;
  }

  load() {
    this.error.set('');
    const api = '/api/v1/drive/articles';
    const slug = this.slug();
    if (!slug) {
      this.http.get<{ slug: string; title: string }[]>(api).subscribe({
        next: articles => this.articles.set(articles),
        error: (error: HttpErrorResponse) => this.showError(error),
      });
      document.title = 'Articles | Limestreet';
      return;
    }
    this.http.get<{ article: ArticleContent; sourceUrl?: string }>(api + '/' + encodeURIComponent(slug)).subscribe({
      next: ({ article, sourceUrl }) => {
        this.content.set(article);
        this.sourceUrl.set(sourceUrl ?? '');
        document.title = article.title + ' | Limestreet';
        afterNextRender(() => this.trackSections(), { injector: this.injector });
      },
      error: (error: HttpErrorResponse) => this.showError(error),
    });
  }

  private trackSections() {
    const fragment = () => document.getElementById(window.location.hash.slice(1));
    // Resolve bookmarks once the article is rendered, even when it has no contents menu.
    fragment()?.scrollIntoView();
    const headings = this.contents()
      .flatMap(entry => [entry, ...entry.children])
      .map(link => document.getElementById(link.id))
      .filter((el): el is HTMLElement => el !== null);
    if (!headings.length) return;
    const lastFirst = [...headings].reverse();

    const update = () => {
      const end = document.documentElement.scrollHeight - window.innerHeight;
      const atEnd = window.scrollY >= end - 1;
      const target = fragment();
      if (target) {
        // Prefer the anchor while it is aligned, including at a clamped page end.
        const top = target.getBoundingClientRect().top;
        const margin = parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
        if (Math.abs(top - margin) <= 1 || (atEnd && top >= 0)) {
          const selected = lastFirst.find(heading => heading.contains(target));
          if (selected) {
            this.activeSection.set(selected.id);
            return;
          }
        }
      }
      const readingLine = Math.min(120, window.innerHeight / 5);
      const current = atEnd && end > 0 ? lastFirst[0]
        : lastFirst.find(heading => heading.getBoundingClientRect().top <= readingLine);
      this.activeSection.set((current ?? headings[0]).id);
    };
    update();
    const events = new AbortController();
    window.addEventListener('scroll', update, { signal: events.signal, passive: true });
    window.addEventListener('resize', update, { signal: events.signal });
    window.addEventListener('hashchange', update, { signal: events.signal });
    document.addEventListener('toggle', update, { signal: events.signal, capture: true });
    this.destroyRef.onDestroy(() => events.abort());
  }

  private showError(error: HttpErrorResponse) {
    this.error.set(typeof error.error?.message === 'string' ? error.error.message : 'Could not load Articles. Try again.');
  }
}
