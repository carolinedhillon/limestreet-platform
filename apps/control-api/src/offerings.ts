import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ServiceUnavailableException } from '@nestjs/common';
import { parse } from 'yaml';

export const offeringsEntry = { slug: 'offerings', title: 'AI-driven enterprise solutions' };

type Pillar = {
  id: string; title: string; summary: string; expansion: string[]; outcome: string;
  typical_problems: string[]; finance_lens: string;
};
type OfferingsContent = {
  subtitle: string;
  intro: string;
  call_to_action: { label: string; destination: string };
  pillars: Pillar[];
  fde: {
    title: string; definition: string; disciplines?: { title: string; text: string }[];
    steps: { title: string; summary?: string; text: string }[]; client_gets: string[];
  };
  products: { items: { name: string; description: string; page_url: string }[] };
  team: { background: string; members: { name: string; role: string; bio: string }[] };
  applications: { items: { label: string; logo: string }[] };
  alliances: { items: { name: string; description: string }[] };
};

const fdeIcons = ['lightbulb_outline', 'search', 'rule', 'published_with_changes', 'school'];

const pillarIcons: Record<string, string> = {
  'oracle-finance': 'storage',
  'data-platforms': 'dataset',
  'ai-platforms': 'psychology',
  'strategy-advisory': 'explore',
};

const allianceIcons: Record<string, string> = {
  Oracle: 'account_balance',
  Databricks: 'account_tree',
  Snowflake: 'storage',
};

let cachedContent: OfferingsContent | undefined;

function offeringsContent(): OfferingsContent {
  cachedContent ??= parse(readFileSync(join(__dirname, '../content/offerings.yaml'), 'utf8')) as OfferingsContent;
  return cachedContent;
}

function clientContacts(value?: string): { label: string; text: string; icon: string }[] {
  if (!value) return [];
  try {
    const contacts: unknown = JSON.parse(value);
    if (!contacts || Array.isArray(contacts) || typeof contacts !== 'object') throw new Error();
    return Object.entries(contacts).map(([label, text]) => {
      if (!label.trim() || typeof text !== 'string' || !text.trim()) throw new Error();
      return { label, text, icon: 'business' };
    });
  } catch {
    throw new ServiceUnavailableException('The local offerings client directory is invalid.');
  }
}

function localResearchSection(value: string) {
  try {
    const { heading, body, bullets, sources } = JSON.parse(value);
    const hasText = (text: unknown): text is string => typeof text === 'string' && text.trim().length > 0;
    if (!hasText(heading) || !hasText(body) || !Array.isArray(bullets) || !bullets.every(hasText) ||
        !Array.isArray(sources)) throw new Error();
    const links = sources.map(({ label, url }) => {
      if (!hasText(label) || !hasText(url) || new URL(url).protocol !== 'https:') throw new Error();
      return { label, url };
    });
    return { id: 'restrictions', icon: 'description', heading, body, bullets, sources: links };
  } catch {
    throw new ServiceUnavailableException('The local offerings research section is invalid.');
  }
}

export function offeringsArticle(localContacts?: string, localResearch?: string) {
  const content = offeringsContent();
  const clients = clientContacts(localContacts);
  return {
    article: {
      title: offeringsEntry.title,
      titleHidden: true,
      subtitle: content.subtitle,
      callToAction: content.call_to_action,
      sections: [
        {
          id: 'offerings', heading: 'Services', headingHidden: true, icon: 'work_outline', layout: 'columns',
          body: content.intro,
          entries: content.pillars.map((pillar) => ({
            label: pillar.title,
            icon: pillarIcons[pillar.id] ?? 'work_outline',
            text: pillar.summary,
            differentiators: pillar.expansion,
            problems: pillar.typical_problems,
            outcome: pillar.outcome,
            financeLens: pillar.finance_lens,
          })),
        },
        {
          id: 'fde', heading: content.fde.title, icon: 'engineering', layout: 'columns',
          body: content.fde.definition,
          bullets: content.fde.client_gets,
          disciplines: (content.fde.disciplines ?? []).map(({ title, text }) => ({ label: title, text })),
          entries: content.fde.steps.map((step, index) => ({
            label: step.title,
            icon: fdeIcons[index] ?? 'work_outline',
            text: step.summary ?? step.text,
            detail: step.text,
          })),
        },
        {
          id: 'applications', heading: 'Applications', icon: 'apps', layout: 'logos',
          body: 'Platforms and applications our teams work with on finance and data projects.',
          entries: content.applications.items.map(({ label, logo }) => ({ label, logo })),
        },
        {
          id: 'clients', heading: 'Clients', icon: 'business', layout: 'columns',
          columns: Math.min(clients.length, 5) || undefined,
          body: 'Organisations we have worked with, and the people who lead those relationships.',
          entries: clients,
        },
        {
          id: 'products', heading: 'Products', icon: 'inventory_2', layout: 'columns',
          body: 'Tools and starting points we use to shorten the path from decision to production.',
          entries: content.products.items.map(({ name, description, page_url }) => ({
            label: name, text: description, pageUrl: page_url,
          })),
        },
        {
          id: 'team', heading: 'Team', icon: 'groups', layout: 'columns',
          body: content.team.background,
          entries: content.team.members.map(({ name, role, bio }) => ({ label: name, role, icon: 'person_outline', text: bio })),
        },
        {
          id: 'alliances', heading: 'Alliances', icon: 'handshake', layout: 'columns', columns: 3,
          body: 'Technology platforms we work with on finance and data projects, through formal partnerships.',
          entries: content.alliances.items.map(({ name, description }) => ({
            label: name,
            icon: allianceIcons[name] ?? 'handshake',
            text: description,
          })),
        },
        ...(localResearch ? [localResearchSection(localResearch)] : []),
      ],
    },
  };
}
