import { HttpClient } from '@angular/common/http';
import { afterNextRender, afterRenderEffect, Component, computed, ElementRef, inject, Injector, OnInit, signal, viewChild } from '@angular/core';
import { practiceProducts, productKinds, products, productUrl, type ProductKind } from './products';
import { clientSectors, type ClientLogo } from '../../client-sectors';
import { clientLogoUrl, hasClientLogo } from '../../client-logo-assets';

type Entry = {
  id?: string; headline?: string; positioning?: string;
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

// The rail lists the data and cloud platforms that lead the applications list.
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
  host: { '(window:resize)': 'updateEdges()' },
})
export class OfferingsLanding implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly injector = inject(Injector);
  private readonly rail = viewChild<ElementRef<HTMLElement>>('rail');

  readonly practiceIcons = practiceIcons;
  readonly skillIcons = skillIcons;
  readonly stageMarks = stageMarks;
  readonly products = products;
  readonly footerApps = products.filter(product => product.kind === 'app');
  readonly footerServices = products.filter(product => product.kind === 'service');
  readonly kinds = productKinds;
  readonly productUrl = productUrl;
  readonly practiceProducts = practiceProducts;
  readonly filters = [
    { value: 'all' as const, label: 'All', count: products.length },
    ...(Object.keys(productKinds) as ProductKind[]).map(kind => ({
      value: kind, label: productKinds[kind].plural, count: products.filter(product => product.kind === kind).length,
    })),
  ];
  readonly filter = signal<ProductKind | 'all'>('all');
  readonly visibleProducts = computed(() => this.filter() === 'all' ? products : products.filter(product => product.kind === this.filter()));
  readonly atStart = signal(true);
  readonly atEnd = signal(false);
  readonly content = signal<Offerings | null>(null);
  readonly failed = signal(false);

  private readonly section = (id: string) => computed(() => this.content()?.sections?.find(section => section.id === id));
  readonly practices = computed(() => this.section('offerings')()?.entries ?? []);
  readonly fde = this.section('fde');
  readonly applications = computed(() => this.section('applications')()?.entries ?? []);
  readonly platforms = computed(() => this.applications().slice(0, railSize));
  readonly clients = signal<ClientLogo[]>([]);
  readonly clientGroups = computed(() => clientSectors
    .map(sector => ({ ...sector, clients: this.clients().filter(client => client.sector === sector.value) }))
    .filter(group => group.clients.length));
  readonly team = this.section('team');
  readonly contactUrl = computed(() => {
    const destination = this.content()?.callToAction?.destination ?? '';
    return /^(mailto:|https:\/\/)/.test(destination) ? destination : null;
  });

  constructor() {
    afterRenderEffect(() => {
      this.visibleProducts();
      this.updateEdges();
    });
  }

  ngOnInit() {
    this.http.get<{ article: Offerings }>('/api/v1/drive/articles/offerings').subscribe({
      next: ({ article }) => {
        this.content.set(article);
        // Sections render only after content arrives, so a #fragment from another page is applied here.
        afterNextRender(() => {
          if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
        }, { injector: this.injector });
      },
      error: () => this.failed.set(true),
    });
    // Client logos are optional on this page; if they cannot load, the section stays hidden.
    this.http.get<ClientLogo[]>('/api/v1/client-logos').subscribe({ next: clients => this.clients.set(clients), error: () => {} });
  }

  hasClientLogo(client: ClientLogo) {
    return hasClientLogo(client);
  }

  clientLogoUrl(id: string) {
    return clientLogoUrl(id);
  }

  closeLinksMenu(menu: HTMLDetailsElement): void {
    menu.open = false;
  }

  initials(name: string) {
    return name.split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0].toUpperCase()).join('');
  }

  hideLogo(event: Event) {
    (event.target as HTMLElement).closest('li')?.setAttribute('hidden', '');
  }

  setFilter(value: ProductKind | 'all') {
    this.filter.set(value);
    this.rail()?.nativeElement.scrollTo({ left: 0 });
  }

  scrollProducts(direction: 1 | -1) {
    const rail = this.rail()?.nativeElement;
    if (!rail) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    rail.scrollBy({ left: direction * rail.clientWidth * .85, behavior: reduce ? 'auto' : 'smooth' });
  }

  updateEdges() {
    const rail = this.rail()?.nativeElement;
    if (!rail) return;
    this.atStart.set(rail.scrollLeft <= 1);
    this.atEnd.set(rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 1);
  }
}
