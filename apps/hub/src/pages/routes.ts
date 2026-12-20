import type { Routes } from '@angular/router';
import { pages } from './registry';

export const routes: Routes = [
  { path: "proposals", children: [{ path: "**", loadComponent: () => import("./proposals/proposals").then(m => m.Proposals) }] },
  ...pages.flatMap(page => [
    { path: page.path, loadComponent: page.load },
    ...(page.subpages ?? []).map(subpage => ({ path: page.path + '/' + subpage.path, loadComponent: subpage.load })),
  ]),
  // The standalone offerings page, published separately from the workspace shell.
  { path: 'landing', loadComponent: () => import('./offerings-landing/offerings-landing').then(module => module.OfferingsLanding) },
  { path: 'landing/products/:slug', loadComponent: () => import('./offerings-landing/product-detail').then(module => module.ProductDetail) },
  // The shell renders the landing page for every other URL.
  { path: '**', children: [] },
];
