import { Component, ViewEncapsulation, computed, effect, input } from '@angular/core';
import { parse } from 'yaml';
import { ClientLogos } from './client-logos';
import source from './content/landing.yaml';

type Section = { icon: string; title: string; lede: string };
export type LandingApp = {
  slug: string;
  icon: string;
  title: string;
  description: string;
  intro: string;
  capabilities: { title: string; text: string }[];
  benefits: string[];
  outcomes: string[];
  users: string;
  connects: string[];
};
type Brand = { logo: string; alt?: string; text?: string; height: number };
export type LandingContent = {
  signIn: { label: string; url: string };
  footer: { name: string; tagline: string };
  hero: { title: string; lede: string };
  diagram: {
    caption: string;
    studio: { label: string; action: string; agents: { name: string; task: string }[] };
    engine: { name: string; services: string };
    platforms: { name: string; color: string; summary: string; brands: Brand[] }[];
  };
  engine: Section & { services: { name: string; icon: string; points: string[] }[] };
  levels: Section & { items: { icon: string; title: string; text: string }[] };
  examples: Section & {
    cardBenefitsLabel: string;
    cardOutcomeLabel: string;
    pageLinkLabel: string;
    backLabel: string;
    sections: { capabilities: string; benefits: string; outcomes: string; users: string; connects: string };
    notFound: { title: string; text: string };
    apps: LandingApp[];
  };
  release: Section & { steps: { title: string; text: string }[] };
  security: Section & { items: { icon: string; title: string; text: string }[] };
};

@Component({
  selector: 'ls-landing',
  imports: [ClientLogos],
  templateUrl: './landing.html',
  styleUrl: './landing.css',
  encapsulation: ViewEncapsulation.None,
})
export class Landing {
  readonly content = parse(source) as LandingContent;
  readonly app = input<string | null>(null);
  readonly page = computed((): LandingApp | 'missing' | null => {
    const slug = this.app();
    return slug ? this.content.examples.apps.find(item => item.slug === slug) ?? 'missing' : null;
  });

  constructor() {
    effect(() => {
      const page = this.page();
      const name = this.content.footer.name;
      document.title = page === 'missing' ? `${this.content.examples.notFound.title} · ${name}` : page ? `${page.title} · ${name}` : name;
    });
  }
}
