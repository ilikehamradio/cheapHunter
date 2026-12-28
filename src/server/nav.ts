/** The server shell's main screens, in the order of its navigation bar. */
export type Tab = { path: string; label: string; icon: string; needs?: 'season' | 'patterns' | 'gallery' };

export const TABS: Tab[] = [
  { path: '/forecast', label: 'This week', icon: 'paw' },
  { path: '/forecast/season', label: 'Season log', icon: 'calendar-month-outline', needs: 'season' },
  { path: '/forecast/gallery', label: 'Gallery', icon: 'image-multiple-outline', needs: 'gallery' },
  { path: '/patterns', label: 'Patterns', icon: 'weather-sunset-up', needs: 'patterns' },
  { path: '/account', label: 'Settings', icon: 'cog-outline' },
];

const norm = (p: string) => (p.length > 1 ? p.replace(/\/+$/, '') : p);

/** A main screen (shows the navigation bar instead of a back arrow). */
export const isTopLevel = (path: string) => TABS.some((t) => t.path === norm(path));

/** The tabs a session can use: a share key has only what its owner checked (a Privileged one may have the log without
 *  Patterns, or the Gallery without the log). */
export const tabsFor = (season: boolean, patterns: boolean, gallery: boolean) => TABS.filter((t) => !t.needs || { season, patterns, gallery }[t.needs]);

/** The server's Settings sections (webapp/app.js SET_SECTIONS), in its order, and where each opens. */
/** `to`: the section has moved into the new pages (otherwise it opens the server's usual Settings section). */
export const SERVER_SECTIONS: { id: string; label: string; icon: string; sub: string; to?: string }[] = [
  { id: 'phone', label: 'Connect your phone', icon: 'qrcode-scan', sub: 'A one-time code, added devices', to: '/settings/phone' },
  { id: 'status', label: 'Status', icon: 'server-network', sub: 'Photos waiting, updates', to: '/settings/status' },
  { id: 'photos', label: 'Photos', icon: 'image-multiple-outline', sub: 'Photo storage, folders, SD cards, SFTP inbox', to: '/settings/photos' },
  { id: 'cameras', label: 'Cameras & properties', icon: 'cctv', sub: 'Names, locations, rut dates, trips to your cameras', to: '/settings/cameras' },
  { id: 'location', label: 'Location & time', icon: 'map-marker-outline', sub: 'Where the weather is for, time zone, season dates', to: '/settings/location' },
  { id: 'animals', label: 'Animals', icon: 'paw', sub: 'Which animals live where your cameras are', to: '/settings/animals' },
  { id: 'sharing', label: 'Sharing & access', icon: 'share-variant-outline', sub: 'Share keys, this server’s address, your access key', to: '/settings/sharing' },
  { id: 'backup', label: 'Backup & restore', icon: 'content-save-outline', sub: 'Save everything to one file, or put it back', to: '/settings/backup' },
  { id: 'advanced', label: 'Advanced', icon: 'cog-outline', sub: 'How photos are checked and counted', to: '/settings/advanced' },
];

/**
 * Where a link to the server's usual Settings ("#settings/location") goes now: the new page's route when that section
 * has moved here, else null (the usual page opens).
 */
export function sectionRoute(hash: string): string | null {
  const id = /^#?settings\/([a-z]+)$/.exec(hash)?.[1];
  return SERVER_SECTIONS.find((s) => s.id === id)?.to ?? null;
}

/** The main screen a path belongs to (the side menu on wide screens marks it): Upload under This week, a setting under Settings. */
export function tabOf(path: string): string {
  const p = norm(path);
  if (TABS.some((t) => t.path === p)) return p;
  return p.startsWith('/forecast/') ? '/forecast' : '/account';
}

/** Where a link to the older pages' tabs ("#log", "#settings/location", "#teach") goes here; null when it isn't one. */
const OLD_TABS: Record<string, string> = { '#settings': '/account', '#teach': '/teach', '#log': '/forecast/season', '#photos': '/photos', '#bucks': '/photos', '#patterns': '/patterns', '#upload': '/forecast/upload', '#models': '/settings/models', '#week': '/forecast' };
export function oldHashRoute(hash: string): string | null {
  if (typeof hash !== 'string' || hash.length > 60) return null;
  return OLD_TABS[hash] ?? (hash.startsWith('#settings/') ? (sectionRoute(hash) ?? '/account') : null);
}
