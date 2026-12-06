import { parse } from 'yaml';
import type { LandingApp, LandingContent } from '../../landing';
import landingSource from '../../content/landing.yaml';
import productsSource from '../../content/products.yaml';

export type ProductKind = 'app' | 'service';
export type Product = LandingApp & { kind: ProductKind; tagline?: string };

const apps = (parse(landingSource) as LandingContent).examples.apps;
const content = parse(productsSource) as { practices?: Record<string, string[]>; services: (LandingApp & { tagline?: string })[] };
const services = content.services;

/** The apps shown on /limestreet, followed by the services we deliver. Each has a page at /landing/products/<slug>. */
export const products: readonly Product[] = [
  ...apps.map(app => ({ ...app, kind: 'app' as const })),
  ...services.map(service => ({ ...service, kind: 'service' as const })),
];

export const productKinds: Record<ProductKind, { label: string; plural: string }> = {
  app: { label: 'App', plural: 'Apps' },
  service: { label: 'Service', plural: 'Services' },
};

export const productUrl = (slug: string) => '/landing/products/' + slug;

/** The offerings a Services column links to, in the order listed in products.yaml. Unknown slugs are skipped. */
export function practiceProducts(practiceId: string | undefined): Product[] {
  return (content.practices?.[practiceId ?? ''] ?? [])
    .map(slug => products.find(product => product.slug === slug))
    .filter((product): product is Product => !!product);
}
