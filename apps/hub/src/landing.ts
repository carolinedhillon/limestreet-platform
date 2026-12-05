import { Component, ViewEncapsulation } from '@angular/core';
import { parse } from 'yaml';
import { ClientLogos } from './client-logos';
import source from './content/landing.yaml';

type Section = { icon: string; title: string; lede: string };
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
    app: { icon: string; title: string; summary: string; steps: { verb: string; text: string }[] };
    agents: { icon: string; title: string; items: { name: string; text: string }[] };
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
}
