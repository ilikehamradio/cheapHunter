/** Waypoints, saved shapes (hunt areas / lines) and landowner contact log. */
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { getDb, uid } from './db';
import { listTracks, trackCoords } from './tracking';

export type WaypointIcon = {
  id: string;
  label: string;
  icon: string; // MaterialCommunityIcons name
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
  photo: string | null;
  created: number;
};

export async function listWaypoints() {
  const db = await getDb();
  return db.getAllAsync<Waypoint>('SELECT * FROM waypoints ORDER BY created DESC');
}

export async function getWaypoint(id: string) {
  const db = await getDb();
  return db.getFirstAsync<Waypoint>('SELECT * FROM waypoints WHERE id = ?', id);
}

export async function addWaypoint(lon: number, lat: number, icon = 'pin', name?: string) {
  const db = await getDb();
  const ic = iconFor(icon);
  const id = uid();
  const n = name ?? `${ic.label} ${new Date().toLocaleDateString()}`;
  await db.runAsync(
    'INSERT INTO waypoints (id, name, icon, color, lat, lon, created) VALUES (?, ?, ?, ?, ?, ?, ?)',
    id, n, ic.id, ic.color, lat, lon, Date.now(),
  );
  return id;
}

export async function updateWaypoint(w: Waypoint) {
  const db = await getDb();
  await db.runAsync(
    'UPDATE waypoints SET name = ?, icon = ?, color = ?, lat = ?, lon = ?, notes = ?, photo = ? WHERE id = ?',
    w.name, w.icon, w.color, w.lat, w.lon, w.notes, w.photo, w.id,
  );
}

export async function deleteWaypoint(id: string) {
  const db = await getDb();
  await db.runAsync('DELETE FROM waypoints WHERE id = ?', id);
}

// ---------- shapes ----------

export type Shape = { id: string; name: string; type: 'line' | 'polygon'; color: string; coords: [number, number][]; notes: string | null; created: number };

export async function listShapes(): Promise<Shape[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<any>('SELECT * FROM shapes ORDER BY created DESC');
  return rows.map((r) => ({ ...r, coords: JSON.parse(r.coords) }));
}

export async function saveShape(name: string, type: Shape['type'], coords: [number, number][], color = '#ffb300') {
  const db = await getDb();
  await db.runAsync(
    'INSERT INTO shapes (id, name, type, color, coords, created) VALUES (?, ?, ?, ?, ?, ?)',
    uid(), name, type, color, JSON.stringify(coords), Date.now(),
  );
}

export async function deleteShape(id: string) {
  const db = await getDb();
  await db.runAsync('DELETE FROM shapes WHERE id = ?', id);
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

export type ContactRow = { feature_key: string; owner: string | null; status: string; phone: string | null; email: string | null; notes: string | null; updated: number };

export async function getContact(key: string) {
  const db = await getDb();
  return db.getFirstAsync<ContactRow>('SELECT * FROM landowner_contacts WHERE feature_key = ?', key);
}

export async function saveContact(c: Omit<ContactRow, 'updated'>) {
  const db = await getDb();
  await db.runAsync(
    'INSERT OR REPLACE INTO landowner_contacts (feature_key, owner, status, phone, email, notes, updated) VALUES (?, ?, ?, ?, ?, ?, ?)',
    c.feature_key, c.owner, c.status, c.phone, c.email, c.notes, Date.now(),
  );
}

export async function listContacts() {
  const db = await getDb();
  return db.getAllAsync<ContactRow & { acres: number | null; county: string | null; minx: number; miny: number; maxx: number; maxy: number; docs: number }>(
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
  return db.getAllAsync<PermissionDoc>('SELECT * FROM permission_docs WHERE feature_key = ? ORDER BY created DESC', featureKey);
}

/**
 * Copy a photo / screenshot / PDF into app storage (so it's kept offline and survives
 * the camera roll being cleaned up) and attach it to the parcel. Also makes sure the
 * parcel shows up in the landowner contacts list.
 */
export async function addPermissionDoc(featureKey: string, owner: string | null, src: { uri: string; mime?: string | null; name?: string | null }) {
  const db = await getDb();
  const id = uid();
  const mime = src.mime || (/\.pdf$/i.test(src.uri) ? 'application/pdf' : 'image/jpeg');
  const ext = mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : mime === 'image/heic' ? 'heic' : 'jpg';
  const dir = new Directory(Paths.document, 'permission');
  dir.create({ intermediates: true, idempotent: true });
  const dest = new File(dir, `${id}.${ext}`);
  new File(src.uri).copySync(dest);
  await db.runAsync(
    'INSERT INTO permission_docs (id, feature_key, uri, mime, name, created) VALUES (?, ?, ?, ?, ?, ?)',
    id, featureKey, dest.uri, mime, src.name ?? null, Date.now(),
  );
  await db.runAsync(
    `INSERT OR IGNORE INTO landowner_contacts (feature_key, owner, status, updated) VALUES (?, ?, 'none', ?)`,
    featureKey, owner, Date.now(),
  );
  return id;
}

export async function deletePermissionDoc(doc: PermissionDoc) {
  const db = await getDb();
  try {
    const f = new File(doc.uri);
    if (f.exists) f.delete();
  } catch {}
  await db.runAsync('DELETE FROM permission_docs WHERE id = ?', doc.id);
}

export async function sharePermissionDoc(doc: PermissionDoc) {
  await Sharing.shareAsync(doc.uri, { mimeType: doc.mime, dialogTitle: 'Written permission' });
}

/** Statuses keyed by feature key, for coloring parcels on the map. */
export async function contactStatusMap(): Promise<Record<string, string>> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ feature_key: string; status: string }>('SELECT feature_key, status FROM landowner_contacts');
  return Object.fromEntries(rows.map((r) => [r.feature_key, r.status]));
}

// ---------- GPX export ----------

const esc = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!);

export async function exportGpx() {
  const wps = await listWaypoints();
  const tracks = await listTracks();
  const shapes = await listShapes();
  let out = `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Cheap Hunter" xmlns="http://www.topografix.com/GPX/1/1">\n`;
  for (const w of wps) {
    out += `  <wpt lat="${w.lat}" lon="${w.lon}"><time>${new Date(w.created).toISOString()}</time><name>${esc(w.name)}</name>`;
    if (w.notes) out += `<desc>${esc(w.notes)}</desc>`;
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
  const f = new File(Paths.cache, `cheap-hunter-${new Date().toISOString().slice(0, 10)}.gpx`);
  f.create({ overwrite: true });
  f.write(out);
  await Sharing.shareAsync(f.uri, { mimeType: 'application/gpx+xml', dialogTitle: 'Export GPX', UTI: 'com.topografix.gpx' });
}
