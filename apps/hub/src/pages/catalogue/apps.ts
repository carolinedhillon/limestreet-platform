export type AppRecord = { id: string; name: string; backend: boolean; repositoryUrl?: string };

export function backendLabel(app: AppRecord) {
  return app.backend ? 'Backend' : 'Static';
}

export function setupUrl(app: AppRecord) {
  return '/catalogue/' + app.id + '/setup';
}
