import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, inject, input, signal } from '@angular/core';

type ArticleContent = {
  title: string;
  subtitle?: string;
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

@Component({
  selector: 'ls-article',
  templateUrl: './article.html',
  styleUrl: './article.css',
})
export class Article implements OnInit {
  private readonly http = inject(HttpClient);
  readonly slug = input<string | null>(null);
  readonly articles = signal<{ slug: string; title: string }[] | null>(null);
  readonly content = signal<ArticleContent | null>(null);
  readonly sourceUrl = signal('');
  readonly error = signal('');
  readonly sections = [
    { id: 'scenario', label: 'The scenario' },
    { id: 'evidence', label: 'Evidence paths' },
    { id: 'steps', label: 'Investigation steps' },
    { id: 'toolkit', label: 'AI toolkit' },
    { id: 'controls', label: 'Close controls' },
    { id: 'summary', label: 'Summary' },
  ];
  readonly findings = [
    { key: 'total_movement', label: 'Total movement' },
    { key: 'reserve_adjustment', label: 'Reserve adjustment' },
    { key: 'routine_claims_activity', label: 'Routine claims activity' },
    { key: 'close_status', label: 'Close status' },
  ];

  ngOnInit() {
    this.load();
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
    this.http.get<{ article: ArticleContent; sourceUrl: string }>(api + '/' + encodeURIComponent(slug)).subscribe({
      next: ({ article, sourceUrl }) => {
        this.content.set(article);
        this.sourceUrl.set(sourceUrl);
        document.title = article.title + ' | Limestreet';
      },
      error: (error: HttpErrorResponse) => this.showError(error),
    });
  }

  private showError(error: HttpErrorResponse) {
    this.error.set(typeof error.error?.message === 'string' ? error.error.message : 'Could not load Articles. Try again.');
  }
}
