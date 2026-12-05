export type AppRecord = { id: string; name: string; backend: boolean; repositoryUrl?: string };

export function setupUrl(app: AppRecord) {
  return '/catalogue/' + app.id + '/setup';
}
