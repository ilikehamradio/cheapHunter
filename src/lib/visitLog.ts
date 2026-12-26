/**
 * "I was at a camera" (A11): the choices of the Forecast page's visit form, as on the CheapHunter Forecast web app's
 * Season log (which camera, what you did, when, a note). Pure functions, so they're easy to test.
 */
import type { CamPickCamera, CamPickProperty } from './cameraPick';
import type { VisitKind } from './forecastServer';

export const VISIT_KINDS: { value: Exclude<VisitKind, ''>; label: string }[] = [
  { value: 'card', label: 'Pulled the card' },
  { value: 'refill', label: 'Filled the feeder' },
  { value: 'check', label: 'Checked the camera' },
  { value: 'removed', label: 'Took the camera down' },
  { value: 'other', label: 'Something else' },
];

/** The choices of "What did you do?": Took the camera down only for a server that takes it (takenDownSupported). */
export const visitKinds = (takenDown: boolean) => VISIT_KINDS.filter((k) => takenDown || k.value !== 'removed');

/**
 * One choice of "Which camera?": "c:<camera>", "p:<property>" (several cameras at a property, or somewhere at a
 * property with no cameras yet) or "any" (no cameras or properties known yet: the server's default property).
 */
export type WherePick = { value: string; label: string; propertyId?: number; camera?: string };
export type WhereGroup = { label: string | null; picks: WherePick[] };

/**
 * The cameras by property (a heading per property when there are several), each property ending with "Several
 * cameras" (a trip round more than one). Cameras with no property known go under the first property.
 */
export function whereGroups(props: CamPickProperty[], cams: CamPickCamera[]): WhereGroup[] {
  const many = props.length > 1;
  const first = props[0]?.property_id ?? 1;
  const out = props
    .map((p) => {
      const own = cams.filter((c) => (c.property_id ?? first) === p.property_id);
      const picks: WherePick[] = own.map((c) => ({ value: `c:${c.camera}`, label: c.name, propertyId: p.property_id, camera: c.camera }));
      if (own.length > 1 || (many && own.length)) picks.push({ value: `p:${p.property_id}`, label: many ? `Several cameras at ${p.name}` : 'Several cameras', propertyId: p.property_id });
      return { label: many ? p.name : null, picks };
    })
    .filter((g) => g.picks.length);
  if (out.length) return out;
  if (props.length) return [{ label: null, picks: props.map((p) => ({ value: `p:${p.property_id}`, label: `Somewhere at ${p.name}`, propertyId: p.property_id })) }];
  return [{ label: null, picks: [{ value: 'any', label: 'At my cameras' }] }];
}

/** Chips while the choices are few; a drop-down for many cameras or several properties (long names stay readable). */
export const whereAsChips = (groups: WhereGroup[]) => groups.length === 1 && groups[0].picks.length <= 6;

/**
 * Where the form starts: the camera the page's Cameras: picker shows, or its property's "Several cameras", or the
 * only camera there is. Otherwise nothing: the hunter picks (a wrong camera picked for them is worse than a tap).
 */
export function startWhere(groups: WhereGroup[], picked: string): string {
  const all = groups.flatMap((g) => g.picks);
  if (all.some((x) => x.value === picked)) return picked;
  const cams = all.filter((x) => x.camera);
  if (cams.length === 1) return cams[0].value;
  return !cams.length && all.length === 1 ? all[0].value : '';
}

export type WhenPick = { value: 'now' | 'morning' | 'yesterday'; label: string; at: Date };

/** Just now; This morning (8 AM today), once it's past 8:30 AM; Yesterday (this time yesterday). */
export function whenPicks(now = new Date()): WhenPick[] {
  const out: WhenPick[] = [{ value: 'now', label: 'Just now', at: now }];
  const eight = new Date(now);
  eight.setHours(8, 0, 0, 0);
  if (now.getTime() - eight.getTime() >= 30 * 60e3) out.push({ value: 'morning', label: 'This morning', at: eight });
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  out.push({ value: 'yesterday', label: 'Yesterday', at: y });
  return out;
}

/** A date as the time box's value (YYYY-MM-DDTHH:MM, the phone's local time). */
export function boxValue(d: Date): string {
  const z = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`;
}

/** The time box's value back to a date (local time), or null when it isn't one. */
export function fromBox(v: string): Date | null {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(v);
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  return Number.isNaN(d.getTime()) || d.getMonth() !== +m[2] - 1 ? null : d;
}

/** Why the form can't be sent yet, in plain words; null when it can. A little ahead is fine (clocks differ). */
export function visitProblem(where: string, at: Date | null, now = new Date(), kind: VisitKind = ''): string | null {
  if (!where) return kind === 'removed' ? 'Pick the camera you took down.' : 'Pick the camera you were at.';
  if (!at) return 'Pick when you were there.';
  if (at.getTime() > now.getTime() + 3600e3) return 'That’s in the future: pick when you were there.';
  // taking a camera down is about one camera: a whole property (or "somewhere") isn't enough, as on the server
  if (kind === 'removed' && !where.startsWith('c:')) return 'Pick the camera you took down.';
  return null;
}
