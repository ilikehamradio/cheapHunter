/**
 * Checks every item of a backup before a restore writes anything, so a damaged or hand-edited backup (or one from
 * another version) can't put an item on the phone that a screen can't show: a spot whose place is text or off the
 * planet, a date that isn't a date, an area whose outline can't be read, a track's points without their track.
 *
 * The rule, the same for every table:
 *   - something the item can't be without (its id, name, place, date, outline) is missing or wrong: the item is
 *     left out, and counted so the restore can say so in plain words;
 *   - anything else that is wrong (a note that isn't text, a color that isn't a color) is emptied or set to the
 *     usual value, and the item is kept.
 */
import type { SqlValue } from './platform/sql';

export type Row = Record<string, SqlValue>;

/** What a column holds. */
type Kind = 'id' | 'name' | 'text' | 'num' | 'date' | 'lat' | 'lon' | 'color' | 'flag';
/** [kind, 'need'] can't be missing; [kind] may be empty; [kind, , value] is set to `value` when missing or wrong. */
type Col = [Kind, ('need' | undefined)?, SqlValue?];

/** The tables a backup holds whose items are checked here (custom_sources has its own check: sanitizeCustomSource). */
export type CheckedTable = 'waypoints' | 'tracks' | 'track_points' | 'shapes' | 'landowner_contacts' | 'permission_docs' | 'features';

/**
 * Every column of the backed-up tables. Kept in step with the database by a test (backupClean.test.ts): a column
 * added to a table without a line here fails it.
 */
export const BACKUP_COLUMNS: Record<CheckedTable, Record<string, Col>> = {
  waypoints: {
    id: ['id', 'need'], name: ['name', 'need'], icon: ['text'], color: ['color'], // the restore fills these two in
    lat: ['lat', 'need'], lon: ['lon', 'need'], notes: ['text'], photo: ['text'], photos: ['text'],
    game: ['text'], game_subtype: ['text'], game_other: ['text'], weapon: ['text'], weapon_other: ['text'],
    antler_points: ['num'], weight: ['num'], weight_unit: ['text'], taken_at: ['date'],
    facing: ['num'], fov: ['num'], server_camera: ['text'], server_id: ['text'], created: ['date', 'need'],
  },
  tracks: {
    id: ['id', 'need'], name: ['name', 'need'], color: ['color', , '#ff3b30'], started: ['date', 'need'], ended: ['date'],
    distance: ['num', , 0], visible: ['flag', , 1],
  },
  track_points: {
    track_id: ['id', 'need'], t: ['date', 'need'], lat: ['lat', 'need'], lon: ['lon', 'need'], alt: ['num'], acc: ['num'],
  },
  shapes: {
    id: ['id', 'need'], name: ['name', 'need'], type: ['text', 'need'], color: ['color', , '#ffb300'], coords: ['text', 'need'],
    notes: ['text'], created: ['date', 'need'],
  },
  landowner_contacts: {
    feature_key: ['id', 'need'], owner: ['text'], status: ['text', , 'none'], phone: ['text'], email: ['text'], notes: ['text'],
    updated: ['date', 'need'],
  },
  permission_docs: {
    id: ['id', 'need'], feature_key: ['id', 'need'], uri: ['name', 'need'], mime: ['name', 'need'], name: ['text'], created: ['date', 'need'],
  },
  features: {
    key: ['id', 'need'], kind: ['name', 'need'], source_id: ['name', 'need'], owner: ['text'], owner2: ['text'], mail: ['text'],
    site: ['text'], acres: ['num'], parcel_no: ['text'], county: ['text'], value: ['num'], legal: ['text'], cls: ['text'],
    access: ['text'], unit_name: ['text'], attrs: ['text'], geom: ['text', 'need'],
    minx: ['lon', 'need'], miny: ['lat', 'need'], maxx: ['lon', 'need'], maxy: ['lat', 'need'], updated: ['date', 'need'],
  },
};

/** The latest moment a date can hold (new Date() past this is "Invalid Date"). */
const MAX_DATE = 8.64e15;
const NUMBER_TEXT = /^\s*-?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?\s*$/i;

/** A finite number, also from text that is only a number ("33.3"); anything else is null. */
export function numberOrNull(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && NUMBER_TEXT.test(v)) {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** A moment a screen can show as a date: a number from 0 up to the last date there is. */
export function dateOrNull(v: unknown): number | null {
  const n = numberOrNull(v);
  return n !== null && n >= 0 && n <= MAX_DATE ? Math.round(n) : null;
}

export const latOrNull = (v: unknown): number | null => {
  const n = numberOrNull(v);
  return n !== null && Math.abs(n) <= 90 ? n : null;
};
export const lonOrNull = (v: unknown): number | null => {
  const n = numberOrNull(v);
  return n !== null && Math.abs(n) <= 180 ? n : null;
};

const COLOR = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
/** A color the map can draw ("#f00", "#ff3b30"), or null. */
export const colorOrNull = (v: unknown): string | null => (typeof v === 'string' && COLOR.test(v.trim()) ? v.trim() : null);

/** One value as its column holds it, or null when it's missing or wrong. */
function value(kind: Kind, v: unknown): SqlValue {
  switch (kind) {
    case 'id':
      return typeof v === 'string' && v.trim() !== '' && v.length <= 400 ? v : null;
    case 'name':
      return typeof v === 'string' && v.trim() !== '' ? v : null;
    case 'text':
      return typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : null;
    case 'num':
      return numberOrNull(v);
    case 'date':
      return dateOrNull(v);
    case 'lat':
      return latOrNull(v);
    case 'lon':
      return lonOrNull(v);
    case 'color':
      return colorOrNull(v);
    case 'flag':
      return v === 0 || v === 1 ? v : v === true ? 1 : v === false ? 0 : null;
  }
}

/** A value from another version's column this version doesn't know: kept only as text or a finite number. */
const plain = (v: unknown): SqlValue =>
  typeof v === 'string' ? v : typeof v === 'number' ? (Number.isFinite(v) ? v : null) : typeof v === 'boolean' ? (v ? 1 : 0) : null;

/**
 * An area's or line's outline as the map draws it: a list of [lon, lat] places on the planet, at least two for a
 * line and three for an area. Null when it can't be read (not a list, text that isn't a place, too few points).
 */
export function outlineOrNull(coords: unknown, type: unknown): [number, number][] | null {
  let list: unknown = coords;
  if (typeof coords === 'string') {
    try {
      list = JSON.parse(coords);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(list)) return null;
  const out: [number, number][] = [];
  for (const p of list) {
    if (!Array.isArray(p) || typeof p[0] !== 'number' || typeof p[1] !== 'number') return null;
    const lon = lonOrNull(p[0]);
    const lat = latOrNull(p[1]);
    if (lon === null || lat === null) return null;
    out.push([lon, lat]);
  }
  return out.length >= (type === 'polygon' ? 3 : 2) ? out : null;
}

/** A parcel outline the app can read: a GeoJSON item (an outline with nothing in it is fine, it just isn't drawn). */
function geometryOk(geom: SqlValue): boolean {
  if (typeof geom !== 'string') return false;
  try {
    const g = JSON.parse(geom);
    if (!g || typeof g !== 'object' || Array.isArray(g)) return false;
    return (g.type !== 'Polygon' && g.type !== 'MultiPolygon') || Array.isArray(g.coordinates);
  } catch {
    return false;
  }
}

/** What is checked beyond one column at a time. False: leave the item out. May also repair the row. */
const WHOLE: Partial<Record<CheckedTable, (r: Row) => boolean>> = {
  shapes: (r) => {
    if (r.type !== 'line' && r.type !== 'polygon') return false;
    const outline = outlineOrNull(r.coords, r.type);
    if (!outline) return false;
    r.coords = JSON.stringify(outline);
    return true;
  },
  features: (r) => {
    if (!geometryOk(r.geom)) return false;
    if (typeof r.attrs === 'string') {
      try {
        const a = JSON.parse(r.attrs);
        if (!a || typeof a !== 'object' || Array.isArray(a)) r.attrs = null;
      } catch {
        r.attrs = null;
      }
    }
    return (r.minx as number) <= (r.maxx as number) && (r.miny as number) <= (r.maxy as number);
  },
  tracks: (r) => {
    if ((r.distance as number) < 0) r.distance = 0;
    if (r.ended !== null && r.ended !== undefined && (r.ended as number) < (r.started as number)) r.ended = r.started;
    return true;
  },
};

/**
 * One item as the restore can write it, or null when it has to be left out. Columns this version doesn't know are
 * passed through (the restore drops them); a column the item doesn't have at all stays absent.
 */
export function cleanRow(table: CheckedTable, raw: unknown): Row | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const spec = BACKUP_COLUMNS[table];
  const src = raw as Record<string, unknown>;
  const out: Row = {};
  for (const [k, v] of Object.entries(src)) if (!(k in spec)) out[k] = plain(v);
  for (const [col, [kind, need, usual]] of Object.entries(spec)) {
    const has = col in src;
    const v = has ? value(kind, src[col]) : null;
    if (v !== null) out[col] = v;
    else if (need) return null;
    else if (usual !== undefined) out[col] = usual;
    else if (has) out[col] = null;
  }
  return WHOLE[table]?.(out) === false ? null : out;
}

/** The items of one table that can be restored, and how many were left out. */
export function cleanRows(table: CheckedTable, rows: unknown): { rows: Row[]; skipped: number } {
  if (!Array.isArray(rows)) return { rows: [], skipped: 0 };
  const out: Row[] = [];
  for (const r of rows) {
    const c = cleanRow(table, r);
    if (c) out.push(c);
  }
  return { rows: out, skipped: rows.length - out.length };
}
