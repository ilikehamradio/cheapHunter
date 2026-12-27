/**
 * Every photo of one visit, for the photo viewer. A Season log card stands for a visit and shows its best photo; its
 * other photos are the server's sightings of the card's animal in the visit's time, at its cameras (GET
 * /api/v1/sightings), asked for only when the card is opened. The server decides what a key sees there, as everywhere:
 * photos it may not open come without an id and are left out here. The same rules as the server's web page (plain.js
 * visitPhotos, fixedLabels). Nothing is saved on the phone.
 */
import { apiGet } from './forecastServer';
import { nounOf, nouns, DEER_KINDS, type DayCard, type Season, type SeasonVisit } from './serverPhotos';
import { lookFix, type FixPick } from './fixAnimal';

/** One animal in a photo. name: as just picked by the owner (the season log may not have that animal yet). */
export type PhotoLabel = { label: string; count: number; confidence: number; checked: boolean; name?: string };
export type VisitPhoto = {
  id: number;
  ts: string;
  camera: string;
  /** Its animals of the card's kind; empty: fixed to something that isn't counted (now says what). */
  labels: PhotoLabel[];
  /** Fixed on this screen: what was picked. */
  now?: string;
  saving?: boolean;
  /** The fix that holds it, so fixing it again is about exactly that. */
  correction?: number;
};
/**
 * An opened card's visit. photos: null until they're in; partial: they couldn't be loaded, so only the card's own
 * photo is there. allDeer: the list has every deer of the "All deer" visit, not one kind of it.
 */
export type CardVisit = { card: DayCard; photos: VisitPhoto[] | null; partial: boolean; allDeer: boolean };

const GUESSES = ['model', 'zero-shot'];
const isTs = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(v) && !Number.isNaN(Date.parse(v));

/** The labels a Season log group stands for ("label:any": an animal that is itself named "any"). */
export const groupLabels = (g: string): string[] => (g === 'deer_all' ? DEER_KINDS : [g.startsWith('label:') ? g.slice(6) : g]);

/** The server's sightings as photos, oldest first, one per photo; labels: only these animals (null: any). Junk rows are left out. */
export function normalizeVisitPhotos(rows: unknown, labels: string[] | null): VisitPhoto[] {
  const by = new Map<number, VisitPhoto>();
  for (const r of (Array.isArray(rows) ? rows : []) as any[]) {
    if (!r || !Number.isInteger(r.photo_id) || r.photo_id <= 0 || !isTs(r.ts) || typeof r.label !== 'string' || !r.label || (labels && !labels.includes(r.label))) continue;
    let p = by.get(r.photo_id);
    if (!p) by.set(r.photo_id, (p = { id: r.photo_id, ts: r.ts, camera: typeof r.camera === 'string' ? r.camera : '', labels: [] }));
    if (p.labels.some((x) => x.label === r.label)) continue;
    p.labels.push({
      label: r.label,
      count: Number.isInteger(r.count) && r.count > 0 ? r.count : 1,
      confidence: typeof r.confidence === 'number' && Number.isFinite(r.confidence) ? r.confidence : 0,
      checked: typeof r.id_source === 'string' && !GUESSES.includes(r.id_source),
    });
  }
  return [...by.values()].sort(byTime);
}
const byTime = (a: VisitPhoto, b: VisitPhoto) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : a.id - b.id);

/** A second later, as the server writes times (no zone): its lists end before their "to". */
const nextSecond = (ts: string) => new Date(Date.parse(`${ts}Z`) + 1000).toISOString().slice(0, 19);

/**
 * A card's photos, oldest first. own: the card's own photo, on screen alone since the list couldn't be had. One fixed
 * meanwhile stays in the list with what was picked: the server has it as another animal now, or as none.
 */
export async function getVisitPhotos(c: Pick<DayCard, 'start' | 'end' | 'cameras' | 'group'>, own?: VisitPhoto): Promise<VisitPhoto[]> {
  const q = new URLSearchParams({ from: c.start, to: nextSecond(c.end), cameras: c.cameras.join(','), limit: '10000' });
  const rows = await apiGet(`/sightings?${q}`);
  const photos = normalizeVisitPhotos(rows, groupLabels(c.group));
  if (!own || own.now === undefined || !Array.isArray(rows)) return photos;
  const listed = normalizeVisitPhotos(rows, null).find((p) => p.id === own.id);
  // "Not an animal": in no list any more, so its time is asked for
  const ts = listed?.ts ?? (own.ts || (await lookFix(own.correction ? { correction_id: own.correction } : { photo_id: own.id }).catch(() => null))?.start || '');
  Object.assign(own, { ts, camera: listed?.camera || own.camera });
  return [...photos.filter((p) => p.id !== own.id), own].sort(byTime);
}

/** The card's own photo alone, when the visit's list can't be had: its animals as the card has them. */
export const cardPhoto = (c: DayCard): VisitPhoto => ({
  id: c.photo ?? 0,
  ts: '',
  camera: c.cameras[0] ?? '',
  labels: (c.kinds?.length ? c.kinds : groupLabels(c.group).slice(0, 1)).map((label) => ({ label, count: 1, confidence: c.confidence, checked: c.checked })),
});

/** One photo's animals after a fix: kind (null: all of them) is the picked one now; "Not an animal" and people: gone. */
export function fixedLabels(had: PhotoLabel[], kind: string | null, p: Pick<FixPick, 'label' | 'name' | 'group' | 'count'>): PhotoLabel[] {
  const gone = had.filter((x) => !kind || x.label === kind);
  const left = had.filter((x) => kind && x.label !== kind);
  if (p.group === 'none' || p.group === 'people' || ['none', 'person', 'vehicle'].includes(p.label)) return left;
  const same = left.find((x) => x.label === p.label);
  const n = p.count || gone.reduce((s, x) => s + x.count, 0) || 1;
  return [...left.filter((x) => x !== same), { label: p.label, name: p.name, count: n + (same?.count ?? 0), confidence: 1, checked: true }];
}

/** What the server took a photo for: "Probably doe", "Buck + Doe", "Checked by you: buck". */
export function photoWords(p: VisitPhoto, nameOf: (label: string) => string): string {
  const name = (x: PhotoLabel) => x.name ?? nameOf(x.label);
  if (!p.labels.length) return p.now ? `Checked by you: ${p.now.toLowerCase()}` : 'Not counted any more';
  if (p.labels.length > 1) return p.labels.map(name).join(' + ');
  const x = p.labels[0],
    w = nounOf(name(x));
  const sure = x.checked ? 'Checked by you: ' : x.confidence >= 0.9 ? 'Very likely ' : x.confidence >= 0.6 ? 'Probably ' : 'Maybe ';
  return `${sure}${w}${x.count > 1 ? ` · ${x.count} ${nouns(w)} at once` : ''}`;
}

const ms = (ts: string) => Date.parse(`${ts}Z`);
const byStart = (a: SeasonVisit, b: SeasonVisit) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0);

/** One group's visits in these photos (oldest first), as the server counts them (web.group_log). best: the photo it had. */
function groupVisits(photos: VisitPhoto[], labels: string[], gap: number, best: number | null): SeasonVisit[] {
  const out: (SeasonVisit & { rank: number })[] = [];
  for (const p of photos) {
    const mine = p.labels.filter((x) => labels.includes(x.label));
    if (!mine.length) continue;
    let v = out[out.length - 1];
    if (!v || ms(p.ts) - ms(v.end) > gap) out.push((v = { start: p.ts, end: p.ts, most: 0, cameras: [], photo: null, confidence: 0, checked: false, photos: 0, rank: -1 }));
    v.end = p.ts;
    v.photos!++;
    v.most = Math.max(v.most, mine.reduce((s, x) => s + x.count, 0));
    if (!v.cameras.includes(p.camera)) v.cameras = [...v.cameras, p.camera].sort();
    const top = mine.reduce((a, x) => (Number(x.checked) + x.confidence > Number(a.checked) + a.confidence ? x : a));
    const rank = (top.checked ? 10 : 0) + (p.id === best ? 5 : 0) + top.confidence;
    if (rank > v.rank) Object.assign(v, { rank, photo: p.id, confidence: top.confidence, checked: top.checked });
  }
  return out.map(({ rank: _, ...v }) => v);
}

/**
 * The season log as it will be once the server has the fix of one photo of a visit: a doe visit with one photo now a
 * buck is a "Buck + Doe" visit, and its does stay does. visit.photos already has the photo's new animals; before: the
 * ones it had. The visit's own animals are counted again from its photos; another animal's visit gets or loses just
 * this photo. A new object, as applyFixLocally makes. key: the card's, which the visit keeps.
 */
export function applyPhotoFix(s: Season, visit: CardVisit, id: number, before: PhotoLabel[], key: string): Season {
  const p = visit.photos?.find((x) => x.id === id);
  if (!p || visit.partial) return s;
  const c = visit.card,
    gap = (s.gapMinutes ?? 10) * 60000;
  const log: Record<string, SeasonVisit[]> = Object.assign(Object.create(null), s.log);
  const names: Record<string, string> = Object.assign(Object.create(null), s.names);
  const groups = s.groups.slice();
  const deer = c.group === 'deer_all' || DEER_KINDS.includes(c.group);
  /** The groups this visit's photos tell all about: counted again from them. */
  const own = new Set(c.group === 'deer_all' ? ['deer_all', ...DEER_KINDS] : deer && visit.allDeer ? ['deer_all', c.group] : [c.group]);
  const groupsOf = (xs: PhotoLabel[]) => new Set(xs.flatMap((x) => [Object.keys(log).find((g) => g !== 'deer_all' && groupLabels(g).includes(x.label)) ?? x.label, ...(DEER_KINDS.includes(x.label) && log.deer_all ? ['deer_all'] : [])]));
  const had = groupsOf(before),
    has = groupsOf(p.labels);
  for (const x of p.labels) {
    const g = [...has].find((k) => k !== 'deer_all' && groupLabels(k).includes(x.label))!;
    if (!log[g]) {
      log[g] = [];
      groups.push(g);
    }
    names[g] ??= x.name ?? g;
  }
  const meets = (v: SeasonVisit, a: string, b: string) => v.start <= b && v.end >= a && v.cameras.some((k) => c.cameras.includes(k));
  for (const g of own) {
    if (!log[g]) continue;
    const mine = groupVisits(visit.photos!, groupLabels(g), gap, c.photo);
    if (mine.length) mine[0] = { ...mine[0], cardKey: key };
    log[g] = [...log[g].filter((v) => !(v.start >= c.start && v.end <= c.end && meets(v, c.start, c.end))), ...mine].sort(byStart);
  }
  const near = (n: number) => new Date(ms(p.ts) + n * gap).toISOString().slice(0, 19);
  for (const g of new Set([...had, ...has])) {
    if (own.has(g) || !log[g]) continue;
    const at = log[g].findIndex((v) => meets(v, near(-1), near(1)));
    const v = log[g][at],
      rest = log[g].filter((_, i) => i !== at);
    const count = p.labels.filter((x) => groupLabels(g).includes(x.label)).reduce((n, x) => n + x.count, 0);
    const mark = { photo: id, confidence: 1, checked: true };
    if (has.has(g) && had.has(g)) {
      if (v) log[g] = [...rest, { ...v, ...mark }].sort(byStart);
    } else if (has.has(g)) {
      const next: SeasonVisit = v
        ? { ...v, ...mark, start: v.start < p.ts ? v.start : p.ts, end: v.end > p.ts ? v.end : p.ts, most: Math.max(v.most, count), cameras: [...new Set([...v.cameras, p.camera])].sort(), photos: (v.photos ?? 1) + 1 }
        : { ...mark, start: p.ts, end: p.ts, most: count || 1, cameras: [p.camera], photos: 1 };
      log[g] = [...rest, next].sort(byStart);
    } else if (v) log[g] = (v.photos ?? 1) > 1 ? [...rest, { ...v, photos: v.photos! - 1 }].sort(byStart) : rest;
  }
  return { ...s, groups, names, log };
}

/** Whether a card's photos are every deer of its "All deer" visit (a doe-only list isn't, when a buck came along). */
export function hasAllDeer(s: Season, c: DayCard): boolean {
  if (c.group === 'deer_all') return true;
  const all = s.log.deer_all?.find((v) => v.start <= c.start && v.end >= c.end && v.cameras.some((k) => c.cameras.includes(k)));
  return !!all && all.photos !== undefined && all.photos === c.photos;
}

/** The part of a long strip of small pictures that's in view, with a few beside it: [first, one past the last]. */
export const inView = (left: number, width: number, step: number, n: number, extra: number): [number, number] => [
  Math.max(0, Math.floor(left / step) - extra),
  Math.min(n, Math.ceil((left + width) / step) + extra),
];
