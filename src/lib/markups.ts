/**
 * Waypoints, saved shapes (hunt areas / lines) and landowner contact log.
 * Waypoints are called "Spots" in the app; the code and the database keep the old name so
 * backups from any version restore.
 */
import { colorOrNull, dateOrNull, latOrNull, lonOrNull, numberOrNull, outlineOrNull } from './backupClean';
import { getDb, uid } from './db';
import { normalizeFacing, normalizeFov } from './facing';
import { cleanGame, gameKind, gameSubtype, gameSummary, NO_GAME, takenDate, withDefaultTakenAt, type GameFields } from './game';
import { copyIn, deleteFile, writeText } from './platform/files';
import { shareFile } from './platform/share';
import { listTracks, trackCoords, type TrackRow } from './tracking';

export type WaypointIcon = {
  id: string;
  label: string;
  icon: string; // Material Design Icons name (see components/icons.ts)
  color: string;
};

export const WAYPOINT_ICONS: WaypointIcon[] = [
  { id: 'stand', label: 'Tree Stand', icon: 'ladder', color: '#8d5524' },
  { id: 'blind', label: 'Ground Blind', icon: 'home-roof', color: '#556b2f' },
  { id: 'camera', label: 'Trail Camera', icon: 'cctv', color: '#37474f' },
  { id: 'scrape', label: 'Scrape', icon: 'shoe-print', color: '#a0522d' },
  { id: 'rub', label: 'Rub', icon: 'pine-tree', color: '#6d4c41' },
  { id: 'bedding', label: 'Bedding', icon: 'grass', color: '#7cb342' },
  { id: 'food', label: 'Food Plot / Feeding', icon: 'sprout', color: '#43a047' },
  { id: 'sighting', label: 'Sighting', icon: 'binoculars', color: '#1e88e5' },
  { id: 'harvest', label: 'Harvest', icon: 'target', color: '#d32f2f' },
  { id: 'track', label: 'Tracks / Sign', icon: 'paw', color: '#795548' },
  { id: 'turkey', label: 'Turkey', icon: 'turkey', color: '#5d4037' },
  { id: 'duck', label: 'Waterfowl', icon: 'duck', color: '#00838f' },
  { id: 'hog', label: 'Hog', icon: 'pig', color: '#ec407a' },
  { id: 'water', label: 'Water', icon: 'water', color: '#0288d1' },
  { id: 'parking', label: 'Parking', icon: 'car', color: '#455a64' },
  { id: 'camp', label: 'Camp', icon: 'tent', color: '#ef6c00' },
  { id: 'gate', label: 'Gate', icon: 'gate', color: '#616161' },
  { id: 'fence', label: 'Fence / Crossing', icon: 'fence', color: '#9e9e9e' },
  { id: 'flag', label: 'Flag', icon: 'flag', color: '#f4511e' },
  { id: 'pin', label: 'Pin', icon: 'map-marker', color: '#e53935' },
];

export const iconFor = (id: string) => WAYPOINT_ICONS.find((i) => i.id === id) ?? WAYPOINT_ICONS[WAYPOINT_ICONS.length - 1];

export type Waypoint = {
  id: string;
  name: string;
  icon: string;
  color: string;
  lat: number;
  lon: number;
  notes: string | null;
  /** App-storage paths (photos/…), first = cover. */
  photos: string[];
  created: number;
  /** Degrees from true (map) north, 0-359; null: not set. Any spot type (see facing.ts). */
  facing: number | null;
  /** Field of view, whole degrees 1-360; null: the type's default (facing.ts defaultFov). */
  fov: number | null;
  /**
   * A Trail Camera spot linked to a camera on your forecast server (optional; see spotLink.ts): the camera id and
   * the server it is on (serverCacheId). Device-only: never shared, never sent anywhere.
   */
  serverCamera: string | null;
  serverId: string | null;
} & GameFields; // game / subtype / harvest details: Harvest and Sighting spots only (see game.ts)

/**
 * DB row -> Waypoint. `photos` (JSON list) is the real list; `photo` mirrors its first entry so a
 * backup still restores into older versions of the app, which only know one photo.
 * Game columns are null on spots from before them (and are simply ignored by older versions
 * restoring a newer backup); they're cleaned to what the spot's type allows.
 */
type GameRow = {
  game: string | null;
  game_subtype: string | null;
  game_other: string | null;
  weapon: string | null;
  weapon_other: string | null;
  antler_points: number | null;
  weight: number | null;
  weight_unit: string | null;
  taken_at: number | null;
};
type LinkRow = { facing: number | null; fov: number | null; server_camera: string | null; server_id: string | null };
type WaypointRow = Omit<Waypoint, 'photos' | 'facing' | 'fov' | 'serverCamera' | 'serverId' | keyof GameFields> & { photo: string | null; photos: string | null } & Partial<GameRow> & Partial<LinkRow>;
export function parsePhotos(photos: string | null | undefined, photo?: string | null): string[] {
  let list: string[] = [];
  if (photos) {
    try {
      const v = JSON.parse(photos);
      if (Array.isArray(v)) list = v.filter((p): p is string => typeof p === 'string' && p !== '');
    } catch {
      /* damaged: fall back to the single photo */
    }
  }
  // a photo set through the old column only (older version, or data from before the list) still counts
  return photo && !list.includes(photo) ? [photo, ...list] : list;
}
/** What a spot with no name shows as (a damaged saved spot; the app itself never saves one without a name). */
export const NO_NAME = '(no name)';

/** A date for a list row ("11/14/2026"), or '' when the saved value isn't a date: never "Invalid Date". */
export function shortDate(ms: unknown): string {
  const t = dateOrNull(ms);
  return t !== null && t > 0 ? new Date(t).toLocaleDateString() : '';
}

/**
 * A saved spot as the screens use it, or null when it can't be shown at all: its place isn't a number or isn't on
 * the planet (a damaged row). Anything else that is wrong is set right, so no screen shows "NaN", "undefined" or
 * "Invalid Date" or stops on it.
 */
const fromRow = (row: WaypointRow): Waypoint | null => {
  const { photo, photos, game, game_subtype, game_other, weapon, weapon_other, antler_points, weight, weight_unit, taken_at, facing, fov, server_camera, server_id, ...raw } = row;
  const lat = latOrNull(raw.lat);
  const lon = lonOrNull(raw.lon);
  if (lat === null || lon === null || typeof raw.id !== 'string') return null;
  const icon = typeof raw.icon === 'string' && iconFor(raw.icon).id === raw.icon ? raw.icon : 'pin';
  const r = {
    id: raw.id,
    name: typeof raw.name === 'string' && raw.name.trim() !== '' ? raw.name : NO_NAME,
    icon,
    color: colorOrNull(raw.color) ?? iconFor(icon).color,
    lat,
    lon,
    notes: typeof raw.notes === 'string' ? raw.notes : null,
    created: dateOrNull(raw.created) ?? 0,
  };
  const text = (v: unknown) => (typeof v === 'string' ? v : null);
  const g = cleanGame(r.icon, {
    game: text(game),
    gameSubtype: text(game_subtype),
    gameOther: text(game_other),
    weapon: text(weapon),
    weaponOther: text(weapon_other),
    antlerPoints: numberOrNull(antler_points),
    weight: numberOrNull(weight),
    weightUnit: weight_unit === 'kg' ? 'kg' : weight_unit === 'lb' ? 'lb' : null,
    takenAt: dateOrNull(taken_at),
  });
  return { ...r, photos: parsePhotos(text(photos), text(photo)), ...g, ...linkFields(r.icon, { facing, fov, serverCamera: server_camera, serverId: server_id }) };
};
/**
 * The facing and the forecast-camera link, cleaned: a facing is whole degrees 0-359 or null (any type); only a
 * Trail Camera spot keeps a link, and only with both the camera id and the server it's on.
 */
export function linkFields(icon: string, v: { facing?: unknown; fov?: unknown; serverCamera?: unknown; serverId?: unknown }) {
  const cam = typeof v.serverCamera === 'string' && v.serverCamera ? v.serverCamera : null;
  const srv = typeof v.serverId === 'string' && v.serverId ? v.serverId : null;
  const linked = icon === 'camera' && cam !== null && srv !== null;
  return { facing: normalizeFacing(v.facing), fov: normalizeFov(v.fov), serverCamera: linked ? cam : null, serverId: linked ? srv : null };
}
function linkParams(w: Waypoint) {
  const l = linkFields(w.icon, w);
  return [l.facing, l.fov, l.serverCamera, l.serverId];
}

/** Waypoint -> the game columns, cleaned to what its type allows (a Pin keeps no game). */
function gameParams(w: Waypoint) {
  const g = cleanGame(w.icon, w);
  return [g.game, g.gameSubtype, g.gameOther, g.weapon, g.weaponOther, g.antlerPoints, g.weight, g.weightUnit, g.takenAt];
}

/** The spot's type with its game, e.g. "Harvest · Deer · Buck" (just "Tree Stand" for other types). */
export const spotTypeLabel = (w: Pick<Waypoint, 'icon'> & Partial<GameFields>) =>
  [iconFor(w.icon).label, gameSummary(cleanGame(w.icon, w))].filter(Boolean).join(' · ');

/**
 * The type label plus, on a harvest, the date it was taken: "Harvest · Deer · Buck · Nov 14, 2026".
 * For the spots list and the map marker (not GPX, which leaves the harvest details out).
 */
/** A spot needs a name: not empty, not only spaces (the spot page and the map card's quick edit). */
export const spotNameOk = (name: string | null | undefined) => !!name && name.trim() !== '';

export function spotSummary(w: Pick<Waypoint, 'icon'> & Partial<GameFields>): string {
  const t = cleanGame(w.icon, w).takenAt;
  return [spotTypeLabel(w), t != null ? takenDate(t) : ''].filter(Boolean).join(' · ');
}

/**
 * A row of the spots list: type (and game), where it is (distance and direction), then one date:
 * the date taken on a harvest that has one (already in the summary), else the date marked.
 */
export function spotListLine(w: Pick<Waypoint, 'icon' | 'created'> & Partial<GameFields>, where: string): string {
  const taken = cleanGame(w.icon, w).takenAt;
  return [spotSummary(w), where, taken == null ? shortDate(w.created) : ''].filter(Boolean).join(' · ');
}

/**
 * Spots search: name, notes, and the game (game and subtype labels, the typed-in Other game),
 * case-insensitive. Harvest details (weapon, points, weight) are not searched.
 */
export function spotMatches(w: Waypoint, q: string): boolean {
  const t = q.trim().toLowerCase();
  if (!t) return false;
  const g = cleanGame(w.icon, w);
  const hay = [w.name, w.notes, gameKind(g.game)?.label, gameSubtype(g.game, g.gameSubtype)?.label, g.gameOther];
  return hay.some((s) => !!s && s.toLowerCase().includes(t));
}

export async function listWaypoints() {
  const db = await getDb();
  // a damaged spot (no usable place) is left off every list and the map instead of breaking them
  return (await db.all<WaypointRow>('SELECT * FROM waypoints ORDER BY created DESC')).map(fromRow).filter((w): w is Waypoint => w !== null);
}

export async function getWaypoint(id: string) {
  const db = await getDb();
  const r = await db.first<WaypointRow>('SELECT * FROM waypoints WHERE id = ?', id);
  return r ? fromRow(r) : null;
}

/** A new waypoint that isn't saved yet (the editor saves it with insertWaypoint). A new Harvest is taken "now". */
export function draftWaypoint(lon: number, lat: number, icon = 'pin', name?: string): Waypoint {
  const ic = iconFor(icon);
  const now = Date.now();
  return withDefaultTakenAt(ic.id, {
    id: uid(),
    name: name ?? `${ic.label} ${new Date().toLocaleDateString()}`,
    icon: ic.id,
    color: ic.color,
    lat,
    lon,
    notes: null,
    photos: [],
    created: now,
    facing: null,
    fov: null,
    serverCamera: null,
    serverId: null,
    ...NO_GAME,
  }, now);
}

export async function insertWaypoint(w: Waypoint) {
  const db = await getDb();
  await db.run(
    `INSERT INTO waypoints (id, name, icon, color, lat, lon, notes, photo, photos, created,
       game, game_subtype, game_other, weapon, weapon_other, antler_points, weight, weight_unit, taken_at,
       facing, fov, server_camera, server_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    w.id, w.name, w.icon, w.color, w.lat, w.lon, w.notes, w.photos[0] ?? null, JSON.stringify(w.photos), w.created, ...gameParams(w), ...linkParams(w),
  );
  return w.id;
}

/** Create and save a waypoint in one go. */
export async function addWaypoint(lon: number, lat: number, icon = 'pin', name?: string) {
  return insertWaypoint(draftWaypoint(lon, lat, icon, name));
}

export async function updateWaypoint(w: Waypoint) {
  const db = await getDb();
  await db.run(
    `UPDATE waypoints SET name = ?, icon = ?, color = ?, lat = ?, lon = ?, notes = ?, photo = ?, photos = ?,
       game = ?, game_subtype = ?, game_other = ?, weapon = ?, weapon_other = ?, antler_points = ?, weight = ?, weight_unit = ?, taken_at = ?,
       facing = ?, fov = ?, server_camera = ?, server_id = ? WHERE id = ?`,
    w.name, w.icon, w.color, w.lat, w.lon, w.notes, w.photos[0] ?? null, JSON.stringify(w.photos), ...gameParams(w), ...linkParams(w), w.id,
  );
}

/** Delete a waypoint and its photo files. */
export async function deleteWaypoint(id: string) {
  const db = await getDb();
  const row = await db.first<{ photo: string | null; photos: string | null }>('SELECT photo, photos FROM waypoints WHERE id = ?', id);
  for (const p of row ? parsePhotos(row.photos, row.photo) : []) await deleteFile(p);
  await db.run('DELETE FROM waypoints WHERE id = ?', id);
}

/**
 * Take a waypoint off the map and the lists but keep its photo files, so Undo can put it back exactly as it was
 * (insertWaypoint). Returns the spot as it was, or null when it isn't there. Finish with deleteWaypointPhotos.
 */
export async function removeWaypointKeepPhotos(id: string): Promise<Waypoint | null> {
  const w = await getWaypoint(id);
  if (!w) return null;
  const db = await getDb();
  await db.run('DELETE FROM waypoints WHERE id = ?', id);
  return w;
}

/** The photo files of a spot taken out with removeWaypointKeepPhotos, once Undo is no longer offered. */
export async function deleteWaypointPhotos(w: Pick<Waypoint, 'photos'>) {
  for (const p of w.photos) await deleteFile(p).catch(() => {});
}

// ---------- shapes ----------

export type Shape = { id: string; name: string; type: 'line' | 'polygon'; color: string; coords: [number, number][]; notes: string | null; created: number };

export async function listShapes(): Promise<Shape[]> {
  const db = await getDb();
  const rows = await db.all<any>('SELECT * FROM shapes ORDER BY created DESC');
  const out: Shape[] = [];
  for (const r of rows) {
    // one area whose saved outline can't be read is left out, so the others still show on the list and the map
    const type = r.type === 'line' || r.type === 'polygon' ? r.type : null;
    const coords = type ? outlineOrNull(r.coords, type) : null;
    if (!type || !coords || typeof r.id !== 'string') continue;
    out.push({
      id: r.id,
      name: typeof r.name === 'string' && r.name.trim() !== '' ? r.name : NO_NAME,
      type,
      color: colorOrNull(r.color) ?? '#ffb300',
      coords,
      notes: typeof r.notes === 'string' ? r.notes : null,
      created: dateOrNull(r.created) ?? 0,
    });
  }
  return out;
}

export async function saveShape(name: string, type: Shape['type'], coords: [number, number][], color = '#ffb300') {
  const db = await getDb();
  await db.run(
    'INSERT INTO shapes (id, name, type, color, coords, created) VALUES (?, ?, ?, ?, ?, ?)',
    uid(), name, type, color, JSON.stringify(coords), Date.now(),
  );
}

/** Rename a saved area or line (an empty name is ignored). */
export async function renameShape(id: string, name: string) {
  const n = name.trim();
  if (!n) return;
  const db = await getDb();
  await db.run('UPDATE shapes SET name = ? WHERE id = ?', n.slice(0, 80), id);
}

export async function deleteShape(id: string) {
  const db = await getDb();
  await db.run('DELETE FROM shapes WHERE id = ?', id);
}

// ---------- landowner outreach ----------

export const CONTACT_STATUSES = [
  { id: 'none', label: 'Not contacted', color: '#9e9e9e' },
  { id: 'letter', label: 'Letter sent', color: '#1e88e5' },
  { id: 'called', label: 'Called / visited', color: '#8e24aa' },
  { id: 'pending', label: 'Waiting on reply', color: '#fb8c00' },
  { id: 'granted', label: 'Permission granted', color: '#2e7d32' },
  { id: 'denied', label: 'Denied', color: '#c62828' },
] as const;

/**
 * Shown right at the tracker's name, phone and email boxes. What the user types there is kept on the phone and goes
 * into every backup (encrypted only if the backup has a password). Nothing exports, shares or syncs it.
 */
export const CONTACT_STORAGE_NOTE = 'Saved only on this phone and in your backups. Backups aren’t locked unless you add a password when you back up.';
/** The stronger note on New Jersey parcels (Daniel's Law). */
export const CONTACT_NJ_NOTE =
  'New Jersey: some people’s names and contact details are protected by law (Daniel’s Law). Only save details the landowner gave you for this purpose.';

export type ContactRow = { feature_key: string; owner: string | null; status: string; phone: string | null; email: string | null; notes: string | null; updated: number };

export async function getContact(key: string) {
  const db = await getDb();
  return db.first<ContactRow>('SELECT * FROM landowner_contacts WHERE feature_key = ?', key);
}

export async function saveContact(c: Omit<ContactRow, 'updated'>) {
  const db = await getDb();
  await db.run(
    'INSERT OR REPLACE INTO landowner_contacts (feature_key, owner, status, phone, email, notes, updated) VALUES (?, ?, ?, ?, ?, ?, ?)',
    c.feature_key, c.owner, c.status, c.phone, c.email, c.notes, Date.now(),
  );
}

/**
 * Take a parcel off the contacts list: deletes what you typed about the landowner and the parcel's
 * permission documents (files too). The parcel's lines stay only if a downloaded tile still uses them.
 */
export async function deleteContact(featureKey: string) {
  const db = await getDb();
  for (const d of await listPermissionDocs(featureKey)) await deleteFile(d.uri);
  await db.batch([
    ['DELETE FROM permission_docs WHERE feature_key = ?', [featureKey]],
    ['DELETE FROM landowner_contacts WHERE feature_key = ?', [featureKey]],
    ['DELETE FROM features WHERE key = ? AND NOT EXISTS (SELECT 1 FROM feature_tiles ft WHERE ft.key = features.key)', [featureKey]],
  ]);
}

export async function listContacts() {
  const db = await getDb();
  return db.all<ContactRow & { acres: number | null; county: string | null; minx: number; miny: number; maxx: number; maxy: number; docs: number }>(
    `SELECT c.*, f.acres, f.county, f.minx, f.miny, f.maxx, f.maxy,
            (SELECT COUNT(*) FROM permission_docs d WHERE d.feature_key = c.feature_key) AS docs
       FROM landowner_contacts c LEFT JOIN features f ON f.key = c.feature_key
      ORDER BY c.updated DESC`,
  );
}

// ---------- written permission documents ----------

export type PermissionDoc = { id: string; feature_key: string; uri: string; mime: string; name: string | null; created: number };

export async function listPermissionDocs(featureKey: string) {
  const db = await getDb();
  return db.all<PermissionDoc>('SELECT * FROM permission_docs WHERE feature_key = ? ORDER BY created DESC', featureKey);
}

/**
 * Copy a photo / screenshot / PDF into app storage (so it's kept offline and survives
 * the camera roll being cleaned up) and attach it to the parcel. Also makes sure the
 * parcel shows up in the landowner contacts list.
 * `uri` on the stored row is a path relative to the app's data directory.
 */
export async function addPermissionDoc(
  featureKey: string,
  src: { uri?: string; path?: string; blob?: Blob; mime?: string | null; name?: string | null },
) {
  const db = await getDb();
  const id = uid();
  const hint = src.name ?? src.path ?? src.uri ?? '';
  const mime = src.mime || (/\.pdf$/i.test(hint) ? 'application/pdf' : 'image/jpeg');
  const ext = mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : mime === 'image/heic' ? 'heic' : mime === 'image/webp' ? 'webp' : 'jpg';
  const dest = `permission/${id}.${ext}`;
  await copyIn(src, dest);
  await db.run(
    'INSERT INTO permission_docs (id, feature_key, uri, mime, name, created) VALUES (?, ?, ?, ?, ?, ?)',
    id, featureKey, dest, mime, src.name ?? null, Date.now(),
  );
  await db.run(
    `INSERT OR IGNORE INTO landowner_contacts (feature_key, owner, status, updated) VALUES (?, NULL, 'none', ?)`,
    featureKey, Date.now(),
  );
  return id;
}

export async function deletePermissionDoc(doc: PermissionDoc) {
  const db = await getDb();
  await deleteFile(doc.uri);
  await db.run('DELETE FROM permission_docs WHERE id = ?', doc.id);
}

export async function sharePermissionDoc(doc: PermissionDoc) {
  await shareFile(doc.uri, { mime: doc.mime, title: 'Written permission', filename: doc.name ?? undefined });
}

/** Statuses keyed by feature key, for coloring parcels on the map. */
export async function contactStatusMap(): Promise<Record<string, string>> {
  const db = await getDb();
  const rows = await db.all<{ feature_key: string; status: string }>('SELECT feature_key, status FROM landowner_contacts');
  return Object.fromEntries(rows.map((r) => [r.feature_key, r.status]));
}

// ---------- GPX export ----------

const esc = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!);

type GpxParts = { wps?: Waypoint[]; tracks?: TrackRow[]; shapes?: Shape[] };

async function buildGpx({ wps = [], tracks = [], shapes = [] }: GpxParts) {
  let out = `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Cheap Hunter" xmlns="http://www.topografix.com/GPX/1/1">\n`;
  for (const w of wps) {
    out += `  <wpt lat="${w.lat}" lon="${w.lon}"><time>${new Date(w.created).toISOString()}</time><name>${esc(w.name)}</name>`;
    // the game ("Harvest · Deer · Buck") above any notes; harvest details (time taken, weapon, points, weight) are never exported
    const desc = [gameSummary(cleanGame(w.icon, w)) ? spotTypeLabel(w) : '', w.notes ?? ''].filter(Boolean).join('\n');
    if (desc) out += `<desc>${esc(desc)}</desc>`;
    out += `<sym>${esc(iconFor(w.icon).label)}</sym></wpt>\n`;
  }
  for (const t of tracks) {
    const pts = await trackCoords(t.id);
    if (!pts.length) continue;
    out += `  <trk><name>${esc(t.name)}</name><trkseg>\n`;
    for (const p of pts) {
      out += `    <trkpt lat="${p.lat}" lon="${p.lon}">${p.alt != null ? `<ele>${p.alt.toFixed(1)}</ele>` : ''}<time>${new Date(p.t).toISOString()}</time></trkpt>\n`;
    }
    out += `  </trkseg></trk>\n`;
  }
  for (const s of shapes) {
    const pts = s.type === 'polygon' ? [...s.coords, s.coords[0]] : s.coords;
    out += `  <rte><name>${esc(s.name)}</name>\n`;
    for (const [lon, lat] of pts) out += `    <rtept lat="${lat}" lon="${lon}"/>\n`;
    out += `  </rte>\n`;
  }
  out += '</gpx>\n';
  return out;
}

async function shareGpx(out: string, name: string, title: string) {
  await writeText(`exports/${name}`, out);
  await shareFile(`exports/${name}`, { mime: 'application/gpx+xml', title, filename: name });
}

/** A file-name-safe version of a name ("Walk in, Nov 14" -> "walk-in-nov-14"). */
const fileSlug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'item';

export async function exportGpx() {
  const out = await buildGpx({ wps: await listWaypoints(), tracks: await listTracks(), shapes: await listShapes() });
  const d = new Date(); // local date, not UTC
  const name = `cheap-hunter-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.gpx`;
  await shareGpx(out, name, 'Export GPX');
  return out;
}

/** One track as a GPX file, through the share sheet. */
export async function shareTrackGpx(t: TrackRow) {
  const out = await buildGpx({ tracks: [t] });
  await shareGpx(out, `${fileSlug(t.name)}.gpx`, 'Share track (GPX)');
  return out;
}

/** One saved area or line as a GPX route, through the share sheet. */
export async function shareShapeGpx(s: Shape) {
  const out = await buildGpx({ shapes: [s] });
  await shareGpx(out, `${fileSlug(s.name)}.gpx`, s.type === 'polygon' ? 'Share area (GPX)' : 'Share line (GPX)');
  return out;
}
