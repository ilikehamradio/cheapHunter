/**
 * "Same spot as": which cameras watch the same spot (worked out from the map, on its own, or a group picked by hand), for
 * the server's Cameras & properties and the "Cameras and accuracy" screen. Everything the server sends is cleaned here.
 */
const obj = (x: unknown): Record<string, any> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, any>) : {});
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const text = (x: unknown, max = 300): string => (typeof x === 'string' ? x.slice(0, max) : '');
const camId = (x: unknown): string => (typeof x === 'string' && x && x.length <= 200 ? x : '');

export type ViewChoice = 'auto' | 'own' | 'same';
export type Views = {
  /** Camera id -> how it is set, and the cameras it counts as one with now. */
  cameras: Record<string, { view: ViewChoice; mates: string[]; placed: boolean }>;
  /** Each group in the server's words ("Creek and Ridge watch the same spot"). */
  lines: string[];
};
export function normalizeViews(raw: unknown): Views {
  const r = obj(raw);
  const groups = arr(r.groups).map((g) => ({ cameras: arr(obj(g).cameras).map(camId).filter(Boolean), text: text(obj(g).text, 400) }));
  const cameras: Views['cameras'] = {};
  for (const [id, v] of Object.entries(obj(r.cameras))) {
    if (!camId(id)) continue;
    const c = obj(v), g = Number.isInteger(c.group) ? groups[c.group as number] : undefined;
    cameras[id] = { view: c.view === 'own' ? 'own' : c.view === 'hand' ? 'same' : 'auto', mates: (g?.cameras ?? []).filter((x) => x !== id), placed: c.placed === true };
  }
  return { cameras, lines: groups.filter((g) => g.cameras.length > 1 && g.text).map((g) => g.text) };
}
/** What "Same spot as" shows first for a camera. */
export const viewOf = (v: Views | null, id: string): { view: ViewChoice; mates: string[] } => {
  const c = v?.cameras[id];
  return { view: c?.view ?? 'auto', mates: c?.view === 'same' ? [...c.mates] : [] };
};
/** The PUT body when the choice changed, null when it didn't, or what's missing. Only cameras that exist are sent. */
export function viewBody(v: Views | null, id: string, now: { view: ViewChoice; mates: string[] }, known: string[]): { body: Record<string, unknown> | null } | { problem: string } {
  const was = viewOf(v, id), mates = [...new Set(now.mates)].filter((m) => m !== id && known.includes(m)).sort();
  if (now.view === 'same' && !mates.length) return { problem: 'Check at least one camera that watches the same spot, or pick another choice.' };
  if (now.view === was.view && (now.view !== 'same' || JSON.stringify(mates) === JSON.stringify([...was.mates].sort()))) return { body: null };
  return { body: now.view === 'same' ? { view: 'same', with: mates } : { view: now.view } };
}
