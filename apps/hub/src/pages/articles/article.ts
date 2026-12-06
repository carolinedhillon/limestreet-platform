import { NgTemplateOutlet } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { afterNextRender, Component, computed, DestroyRef, effect, ElementRef, inject, Injector, input, OnInit, signal, untracked, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ClientLogos } from '../../client-logos';
import { SessionStore } from '../../session';
import { Tooltip } from '../../tooltip';

type ArticleEntry = { slug: string; title: string; editUrl?: string };
type ArticleNotice = { message: string; state: 'healthy' | 'unavailable' };

const api = '/api/v1/drive/articles';

const slugify = (value: string) => value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 128).replace(/-+$/, '');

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
    layout?: 'columns' | 'logos';
    columns?: number;
    entries?: {
      label: string; text?: string; logo?: string; icon?: string; differentiators?: string[]; differentiator?: string;
      problems?: string[]; outcome?: string; financeLens?: string;
    }[];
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
  imports: [FormsModule, NgTemplateOutlet, ClientLogos, Tooltip],
  templateUrl: './article.html',
  styleUrl: './article.css',
})
export class Article implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly session = inject(SessionStore);
  private readonly newDialog = viewChild<ElementRef<HTMLDialogElement>>('newDialog');
  private readonly deleteDialog = viewChild<ElementRef<HTMLDialogElement>>('deleteDialog');
  readonly slug = input<string | null | undefined>(null);
  readonly builder = input(false);
  readonly canManage = computed(() => this.builder() && this.session.canRegister());
  readonly articles = signal<ArticleEntry[] | null>(null);
  readonly notice = signal<ArticleNotice | null>(null);
  readonly createdSnippet = signal('');
  readonly saving = signal(false);
  readonly createError = signal('');
  readonly pendingDelete = signal<ArticleEntry | null>(null);
  readonly deleting = signal(false);
  readonly deleteError = signal('');
  private slugEdited = false;
  private indexManaged: boolean | null = null;
  newTitle = '';
  newSlug = '';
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

  constructor() {
    // Session permissions arrive after the page loads, so the list is refreshed once management becomes available.
    effect(() => {
      const manage = this.canManage();
      untracked(() => {
        if (!this.slug() && this.indexManaged !== manage) this.loadIndex();
      });
    });
  }

  private loadIndex(force = false) {
    const managed = this.canManage();
    if (!force && this.indexManaged === managed) return;
    this.indexManaged = managed;
    this.http.get<ArticleEntry[]>(managed ? api + '/manage' : api).subscribe({
      next: articles => {
        if (this.indexManaged === managed) this.articles.set(articles);
      },
      error: (error: HttpErrorResponse) => this.showError(error),
    });
  }

  openNew() {
    if (!this.canManage()) return;
    this.newTitle = '';
    this.newSlug = '';
    this.slugEdited = false;
    this.createError.set('');
    this.newDialog()?.nativeElement.showModal();
  }

  titleChanged(title: string) {
    this.newTitle = title;
    if (!this.slugEdited) this.newSlug = slugify(title);
  }

  slugChanged(slug: string) {
    this.newSlug = slug;
    this.slugEdited = !!slug;
  }

  holdWhileBusy(event: Event, busy: boolean) {
    if (busy) event.preventDefault();
  }

  closeNew() {
    if (!this.saving()) this.newDialog()?.nativeElement.close();
  }

  create() {
    if (this.saving() || !this.canManage()) return;
    this.saving.set(true);
    this.createError.set('');
    this.http.post<ArticleEntry & { catalogueEntry: ArticleEntry }>(api, { slug: this.newSlug, title: this.newTitle.trim() }).subscribe({
      next: created => {
        this.saving.set(false);
        this.newDialog()?.nativeElement.close();
        this.notice.set({
          message: created.title + ' was created in Google Drive. Add this entry to GOOGLE_DRIVE_ARTICLES and restart the API to publish it.',
          state: 'healthy',
        });
        this.createdSnippet.set(JSON.stringify(created.catalogueEntry, null, 2));
      },
      error: (error: HttpErrorResponse) => {
        this.saving.set(false);
        if (error.status === 401 || error.status === 403) {
          this.newDialog()?.nativeElement.close();
          this.notice.set({ message: 'Your access changed. Check your permissions before retrying.', state: 'unavailable' });
          return;
        }
        this.createError.set(error.status === 409
          ? 'An article with this slug already exists.'
          : error.status === 400
            ? 'Check the slug and title.'
            : 'The article could not be created. Check the articles folder in Google Drive and try again.');
      },
    });
  }

  requestDelete(entry: ArticleEntry) {
    if (!this.canManage()) return;
    this.deleteError.set('');
    this.pendingDelete.set(entry);
    afterNextRender(() => this.deleteDialog()?.nativeElement.showModal(), { injector: this.injector });
  }

  closeDelete() {
    if (!this.deleting()) this.deleteDialog()?.nativeElement.close();
  }

  confirmDelete() {
    const entry = this.pendingDelete();
    if (!entry || this.deleting() || !this.canManage()) return;
    this.deleting.set(true);
    this.deleteError.set('');
    this.http.delete<unknown>(api + '/' + encodeURIComponent(entry.slug)).subscribe({
      next: () => {
        this.deleting.set(false);
        this.deleteDialog()?.nativeElement.close();
        this.createdSnippet.set('');
        this.notice.set({
          message: entry.title + ' was moved to the Google Drive trash. Remove its entry from GOOGLE_DRIVE_ARTICLES and restart the API to stop listing it.',
          state: 'healthy',
        });
      },
      error: (error: HttpErrorResponse) => {
        this.deleting.set(false);
        if (error.status === 404) {
          this.deleteDialog()?.nativeElement.close();
          this.notice.set({ message: entry.title + ' was not found. The list has been refreshed.', state: 'unavailable' });
          this.loadIndex(true);

          this.notice.set({ message: 'Your access changed. Check your permissions before retrying.', state: 'unavailable' });
          return;
        }
        this.deleteError.set(entry.title + ' could not be deleted. Check the Drive file and try again.');
      },
    });
  }

  articleUrl(slug: string) {
    return (this.builder() ? '/studio/articles/' : '/articles/') + slug;
  }

  sectionUrl(id: string) {
    return window.location.pathname + '#' + id;
  }

  load() {
    this.error.set('');
    const slug = this.slug();
    if (!slug) {
      this.loadIndex();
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
