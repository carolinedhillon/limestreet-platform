export type AppKind = 'page' | 'application';
export type AppRecord = { id: string; name: string; kind: AppKind; backend: boolean; repositoryUrl?: string };

export const kindLabels: Record<AppKind, string> = { page: 'Page', application: 'Application' };

export function setupUrl(app: AppRecord) {
  return '/catalogue/' + app.id + '/setup';
}
