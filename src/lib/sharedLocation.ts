/**
 * Finds a location in a link or text another app handed us: a geo: link, a Google / Apple /
 * OpenStreetMap link, or coordinates anywhere in a text message (decimal, N/W style, DMS, MGRS).
 */
import { toPoint as fromMgrs } from 'mgrs';
import { parseCoordinates } from './geo';

export type SharedLocation =
  | { kind: 'coord'; coord: [number, number]; label: string | null }
  /** No coordinates, but something worth searching for (an address in a geo: link). */
  | { kind: 'query'; query: string }
  /** A short link (maps.app.goo.gl …) that has to be followed online to see where it points. */
  | { kind: 'short'; url: string };

const ok = (lat: number, lon: number) => Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);
const pair = (lat: string | number, lon: string | number): [number, number] | null => (ok(+lat, +lon) ? [+lon, +lat] : null);
const decode = (s: string) => {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '));
  } catch {
    return s;
  }
};

/** "lat,lon" at the start of a string (geo: paths, q= values), with an optional "(label)" after. */
function latLonPrefix(s: string): { coord: [number, number]; label: string | null } | null {
  const m = s.trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)(?:\s*\((.*)\))?/);
  const coord = m && pair(m[1], m[2]);
  return coord ? { coord, label: m![3]?.trim() || null } : null;
}

function fromGeoUri(uri: string): SharedLocation | null {
  // geo:lat,lon[,alt][;u=…][?q=lat,lon(label) | ?q=address][&z=…]
  const m = uri.match(/^geo:([^?]*)(?:\?(.*))?$/i);
  if (!m) return null;
  const params = new URLSearchParams(m[2] ?? '');
  const q = params.get('q');
  if (q) {
    const inQ = latLonPrefix(q);
    if (inQ) return { kind: 'coord', ...inQ };
  }
  const at = latLonPrefix(decode(m[1]).split(';')[0]);
  if (at) return { kind: 'coord', coord: at.coord, label: null };
  if (q?.trim()) return { kind: 'query', query: q.trim() };
  return null;
}

function fromUrl(raw: string): SharedLocation | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\./, '');
  if (/^(maps\.app\.goo\.gl|goo\.gl)$/.test(host)) return { kind: 'short', url: raw };
  const path = decode(u.pathname);
  // Google's place data: !3d<lat>!4d<lon> is the place itself (the @ part is just the camera)
  const data = raw.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (data && pair(data[1], data[2])) return { kind: 'coord', coord: pair(data[1], data[2])!, label: placeName(path) };
  for (const k of ['q', 'query', 'll', 'daddr', 'destination', 'sll', 'center', 'mlat']) {
    const v = u.searchParams.get(k);
    if (!v) continue;
    if (k === 'mlat') {
      const c = pair(v, u.searchParams.get('mlon') ?? '');
      if (c) return { kind: 'coord', coord: c, label: null };
      continue;
    }
    const c = latLonPrefix(v);
    if (c) return { kind: 'coord', coord: c.coord, label: c.label ?? (k === 'll' || k === 'sll' ? u.searchParams.get('q') : null) };
  }
  // /place/40.1,-89.9  or  /@40.1,-89.9,17z  or  /search/40.1,+-89.9
  const inPath = path.match(/(?:^|\/)@?(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/);
  if (inPath && pair(inPath[1], inPath[2])) return { kind: 'coord', coord: pair(inPath[1], inPath[2])!, label: placeName(path) };
  // openstreetmap.org/#map=17/40.1/-89.9
  const osm = u.hash.match(/map=\d+(?:\.\d+)?\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/);
  if (osm && pair(osm[1], osm[2])) return { kind: 'coord', coord: pair(osm[1], osm[2])!, label: null };
  return null;
}

/** "/maps/place/Example+Rd/@…" → "Example Rd" */
function placeName(path: string): string | null {
  const m = path.match(/\/place\/([^/@]+)/);
  if (!m) return null;
  const name = m[1].trim();
  return /^-?\d+(\.\d+)?\s*,/.test(name) ? null : name;
}

/** Coordinates anywhere in free text. */
function fromText(text: string): [number, number] | null {
  const t = text.replace(/[′’]/g, "'").replace(/[″”]/g, '"');
  // the whole thing is coordinates (the search box's own formats)
  const whole = parseCoordinates(t);
  if (whole && ok(whole[1], whole[0])) return whole;
  // N 40.07260 W 89.25970 / 40.07260° N, 89.25970° W
  const hemi = t.match(/([NS])?\s*(\d{1,2}\.\d{3,})\s*°?\s*([NS])?[\s,;]+([EW])?\s*(\d{1,3}\.\d{3,})\s*°?\s*([EW])?/i);
  if (hemi && (hemi[1] || hemi[3]) && (hemi[4] || hemi[6])) {
    const lat = +hemi[2] * (/s/i.test(hemi[1] ?? hemi[3]) ? -1 : 1);
    const lon = +hemi[5] * (/w/i.test(hemi[4] ?? hemi[6]) ? -1 : 1);
    const c = pair(lat, lon);
    if (c) return c;
  }
  // 40.07260, -89.25970 inside a sentence (3+ decimals, so prices and times don't match)
  const dd = t.match(/(-?\d{1,2}\.\d{3,})\s*,?\s+(-?\d{1,3}\.\d{3,})|(-?\d{1,2}\.\d{3,}),(-?\d{1,3}\.\d{3,})/);
  if (dd) {
    const c = pair(dd[1] ?? dd[3], dd[2] ?? dd[4]);
    if (c) return c;
  }
  // 40°9'11.1"N 89°54'53.9"W inside a sentence
  const dms = [...t.matchAll(/(\d{1,3})\s*°\s*(\d{1,2})\s*'\s*(\d{1,2}(?:\.\d+)?)\s*"?\s*([NSEW])/gi)];
  const ns = dms.find((m) => /[NS]/i.test(m[4]));
  const ew = dms.find((m) => /[EW]/i.test(m[4]));
  if (ns && ew) {
    const v = (m: RegExpMatchArray) => (+m[1] + +m[2] / 60 + +m[3] / 3600) * (/[SW]/i.test(m[4]) ? -1 : 1);
    const c = pair(v(ns), v(ew));
    if (c) return c;
  }
  // MGRS: 16T CK 12345 67890 (spaces optional)
  const mgrs = t.toUpperCase().match(/\b(\d{1,2}[C-HJ-NP-X])\s*([A-HJ-NP-Z]{2})\s*(\d{1,5})\s+(\d{1,5})\b|\b(\d{1,2}[C-HJ-NP-X][A-HJ-NP-Z]{2}(?:\d\d){1,5})\b/);
  if (mgrs) {
    const ref = mgrs[5] ?? (mgrs[3].length === mgrs[4].length ? `${mgrs[1]}${mgrs[2]}${mgrs[3]}${mgrs[4]}` : null);
    if (ref) {
      try {
        const [lon, lat] = fromMgrs(ref);
        const c = pair(lat, lon);
        if (c) return c;
      } catch {
        // not MGRS after all
      }
    }
  }
  return null;
}

/** The location in a link or shared text, or null if there isn't one. */
export function findSharedLocation(input: string): SharedLocation | null {
  const text = typeof input === 'string' ? input.trim() : '';
  if (!text) return null;
  if (/^geo:/i.test(text)) return fromGeoUri(text);
  // links inside the text (Cheap Hunter's own shares end with a Google Maps link)
  const urls = text.match(/(?:https?:\/\/|geo:)[^\s<>"']+/gi) ?? [];
  let short: SharedLocation | null = null;
  for (const url of urls) {
    const r = /^geo:/i.test(url) ? fromGeoUri(url) : fromUrl(url);
    if (r?.kind === 'coord') return r;
    if (r?.kind === 'short') short ??= r;
  }
  const c = fromText(text);
  if (c) return { kind: 'coord', coord: c, label: null };
  return short;
}

const MAX_NAME = 80;
/**
 * A name for the spot, when the share has one: the link's own (geo:0,0?q=lat,lon(Name), a Google place), else the first
 * line of a text that also has a link (map apps and Cheap Hunter share "Name", then the link). Null: none.
 */
export function sharedName(label: string | null, text = ''): string | null {
  const clean = (s: string) => s.replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replace(/\s+/g, ' ').trim();
  const good = (s: string) => !!s && !/^(dropped pin|pinned location|your location|my location|location)$/i.test(s) && !/https?:|geo:/i.test(s) && !fromText(s);
  const own = clean(label ?? '');
  if (good(own)) return own.slice(0, MAX_NAME).trim();
  const lines = text.split(/\r?\n/).map(clean).filter(Boolean);
  if (lines.length < 2 || !/https?:\/\/|geo:/i.test(text)) return null;
  return good(lines[0]) && lines[0].length <= MAX_NAME ? lines[0] : null;
}
