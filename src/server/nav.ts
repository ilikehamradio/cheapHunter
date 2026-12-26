/** The server shell's main screens, in the order of its navigation bar. */
export type Tab = { path: string; label: string; icon: string; needs?: 'season' };

export const TABS: Tab[] = [
  { path: '/forecast', label: 'This week', icon: 'paw' },
  { path: '/forecast/season', label: 'Season log', icon: 'calendar-month-outline', needs: 'season' },
  { path: '/patterns', label: 'Patterns', icon: 'weather-sunset-up', needs: 'season' },
  { path: '/account', label: 'Settings', icon: 'cog-outline' },
];

const norm = (p: string) => (p.length > 1 ? p.replace(/\/+$/, '') : p);

/** A main screen (shows the navigation bar instead of a back arrow). */
export const isTopLevel = (path: string) => TABS.some((t) => t.path === norm(path));

/** The tabs a session can use: a share key without the activity scope has no Season log or Patterns. */
export const tabsFor = (canSeeSeason: boolean) => TABS.filter((t) => t.needs !== 'season' || canSeeSeason);

/** The server's Settings sections (webapp/app.js SET_SECTIONS), in its order, and where each opens. */
/** `to`: the section has moved into the new pages (otherwise it opens the server's usual Settings section). */
export const SERVER_SECTIONS: { id: string; label: string; icon: string; sub: string; to?: string }[] = [
  { id: 'phone', label: 'Connect your phone', icon: 'qrcode-scan', sub: 'A one-time code, added devices', to: '/settings/phone' },
  { id: 'status', label: 'Status', icon: 'server-network', sub: 'Photos waiting, updates', to: '/settings/status' },
  { id: 'photos', label: 'Photos', icon: 'image-multiple-outline', sub: 'Where photos come from, folders, storage' },
  { id: 'cameras', label: 'Cameras & properties', icon: 'cctv', sub: 'Names, places, which way they face' },
  { id: 'location', label: 'Location & time', icon: 'map-marker-outline', sub: 'Where the weather is for, time zone' },
  { id: 'animals', label: 'Animals', icon: 'paw', sub: 'Which animals live where your cameras are', to: '/settings/animals' },
  { id: 'sharing', label: 'Sharing & access', icon: 'share-variant-outline', sub: 'Share keys, access key' },
  { id: 'backup', label: 'Backup & restore', icon: 'content-save-outline', sub: 'Download a backup, restore, merge' },
  { id: 'advanced', label: 'Advanced', icon: 'cog-outline', sub: 'How photos are checked and counted', to: '/settings/advanced' },
];
