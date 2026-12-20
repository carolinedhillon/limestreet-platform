import type { ClientLogo } from './client-sectors';

// Logos shipped with the Hub, keyed by client ID. These take precedence over the Drive-backed logos.
const bundledClientLogos: Record<string, string> = {
  '7207c8ef-64fe-458f-88fe-b5591a8162db': 'assets/clients/aviva.ico',
  '68ac5f1f-01e8-41c2-83ae-24788379ce61': 'assets/clients/fidelity-international.ico',
  'b4b31b05-03df-46a4-b9dd-57db1e843d11': 'assets/clients/lancashire.ico',
  '37fd203d-51ae-4ca4-a212-39c86c8440d6': 'assets/clients/landsec.png',
  '2916b344-8038-4857-ab4b-5ad6fd05d5c5': 'assets/clients/tryg.ico',
  '6a883284-f5b2-4df3-9d33-3ce074c252d2': 'assets/clients/intact.ico',
};

export function hasClientLogo(client: ClientLogo) {
  return client.hasLogo || client.id in bundledClientLogos;
}

export function clientLogoUrl(id: string) {
  return bundledClientLogos[id] ?? '/api/v1/client-logos/' + encodeURIComponent(id) + '/image';
}
