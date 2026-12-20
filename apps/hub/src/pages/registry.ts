import type { Type } from '@angular/core';

export type Permission = 'catalogue:read' | 'catalogue:register' | 'release:publish' | 'connector:manage' | 'access:manage';

/** Sidebar sections, in display order. */
export const navGroups = ['Workspace', 'Pages', 'Platform'] as const;
export type NavGroup = typeof navGroups[number];

export type PageLoader = () => Promise<Type<unknown>>;

export type HubPage = {
  /** Top-level URL segment, for example `articles` for `/articles`. */
  path: string;
  label: string;
  icon: string;
  keywords: string;
  group: NavGroup;
  /** Hides the navigation link unless the session has this permission. */
  permission?: Permission;
  /** Signed-out visitors can open public pages, which render without the workspace sidebar. */
  public?: boolean;
  load: PageLoader;
  /**
   * Deeper URLs under the page path. A `:name` segment binds to the component input of the same name,
   * for example `:slug` in `/articles/:slug`.
   */
  subpages?: readonly { path: string; load: PageLoader }[];
};

/** URL segments that the Control API, static assets or Hub shell already serve. */
export const reservedPaths: readonly string[] = ['api', 'apps', 'assets'];

const article = () => import('./articles/article').then(module => module.Article);
const studio = () => import('./articles/article-studio').then(module => module.ArticleStudio);

export const pages: readonly HubPage[] = [
  {
    path: 'catalogue', label: 'Catalogue', icon: 'apps', keywords: 'applications registry register', group: 'Workspace',
    load: () => import('./catalogue/catalogue').then(module => module.CataloguePage),
    subpages: [{ path: ':id/setup', load: () => import('./catalogue/setup').then(module => module.SetupPage) }],
  },
  {
    path: 'articles', label: 'Articles', icon: 'article', keywords: 'finance explainer month-end close', group: 'Pages',
    public: true, load: article, subpages: [{ path: ':slug', load: article }],
  },
  {
    path: 'studio', label: 'Article builder', icon: 'edit_note', keywords: 'article builder create edit drive publish explainer', group: 'Workspace',
    permission: 'catalogue:register', load: studio, subpages: [{ path: 'articles', load: studio }, { path: 'articles/:slug', load: studio }],
  },
  {
    path: 'tests', label: 'Test suites', icon: 'rule', keywords: 'automated proposal tests security evidence', group: 'Platform',
    permission: 'access:manage',
    load: () => import('./tests/tests').then(m => m.TestsPage),
    subpages: [{ path: ':suite', load: () => import('./tests/tests').then(m => m.TestsPage) }],
  },
  {
    path: 'testing', label: 'Testing', icon: 'fact_check', keywords: 'test cases results evidence', group: 'Platform',
    load: () => import('./testing/testing').then(module => module.TestingPage),
  },
  {
    path: 'releases', label: 'Releases', icon: 'publish', keywords: 'preview publish promotion rollback history', group: 'Platform',
    load: () => import('./releases/releases').then(module => module.ReleasesPage),
  },
  {
    path: 'architecture', label: 'Architecture', icon: 'account_tree', keywords: 'diagram design platform topology', group: 'Platform',
    load: () => import('./architecture/architecture').then(module => module.Architecture),
  },
  {
    path: 'drive', label: 'Drive', icon: 'folder_open', keywords: 'google files oauth connection', group: 'Platform',
    load: () => import('./drive/drive').then(module => module.Drive),
  },
  {
    path: 'logos', label: 'Client logos', icon: 'business', keywords: 'client logo brand favicon assets', group: 'Platform',
    permission: 'connector:manage', load: () => import('./logos/logos').then(module => module.LogosPage),
  },
  {
    path: 'access', label: 'People & access', icon: 'manage_accounts', keywords: 'users roles permissions entra invite assign', group: 'Platform',
    permission: 'access:manage', load: () => import('./access/access').then(module => module.AccessPage),
  },
  {
    path: 'progress', label: 'Plan & progress', icon: 'assignment', keywords: 'roadmap milestones executive next steps', group: 'Platform',
    load: () => import('./progress/progress').then(module => module.ProgressPage),
  },
  {
    path: 'operations', label: 'Operations', icon: 'monitor_heart', keywords: 'health database cockpit deployment', group: 'Platform',
    load: () => import('./operations/operations').then(module => module.Operations),
  },
];

/** Finds the page that serves a URL path, or undefined when no page or subpage matches. */
export function matchPage(pathname: string) {
  const segments = pathname.split('/').filter(Boolean);
  const page = pages.find(candidate => candidate.path === segments[0]);
  if (!page) return undefined;
  const rest = segments.slice(1);
  if (!rest.length) return page;
  const matches = page.subpages?.some(subpage => {
    const pattern = subpage.path.split('/');
    return pattern.length === rest.length && pattern.every((part, index) => part.startsWith(':') || part === rest[index]);
  });
  return matches ? page : undefined;
}

export function findPage(path: string | undefined) {
  return pages.find(page => page.path === path);
}
