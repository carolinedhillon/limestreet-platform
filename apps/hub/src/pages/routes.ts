import type { Routes } from '@angular/router';
import { pages } from './registry';

export const routes: Routes = [
  ...pages.flatMap(page => [
    { path: page.path, loadComponent: page.load },
    ...(page.subpages ?? []).map(subpage => ({ path: page.path + '/' + subpage.path, loadComponent: subpage.load })),
  ]),
  // The shell renders the landing page for every other URL.
  { path: '**', children: [] },
];
