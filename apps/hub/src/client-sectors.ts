export type ClientSector = 'banking' | 'insurance' | 'other';
export type ClientLogo = { id: string; name: string; website: string | null; sector: ClientSector; hasLogo: boolean };

/** Sector groups for client logos, in display order. */
export const clientSectors: readonly { value: ClientSector; label: string }[] = [
  { value: 'banking', label: 'Banking' },
  { value: 'insurance', label: 'Insurance' },
  { value: 'other', label: 'Other sectors' },
];
