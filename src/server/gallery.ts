/**
 * The Photos screen of the server shell: the season log's visits as galleries. Bucks first (the most wanted), then
 * the less common visitors, rarest first; a visit the computer wasn't sure about is left out and counted. Every
 * visit of every animal is in the Season log. The same rules as the server's usual Photos page.
 */
import type { DayCard, Season } from '../lib/serverPhotos';

/** How sure the computer must be for a visit to be shown here (visits checked by eye always are). */
export const SURE = 0.75;
const COMMON = ['deer_all', 'buck', 'doe', 'deer', 'other'];

export type Gallery = { group: string; title: string; noun: string; cards: DayCard[]; skipped: number };

const nounOf = (name: string) => name.replace(/\s*\(.*\)$/, '').replace(/^Any /, '').toLowerCase();

function galleryOf(s: Season, group: string): Gallery | null {
  const name = s.names[group] ?? group;
  const all = (s.log[group] ?? []).filter((v) => v.photo != null);
  const ok = all.filter((v) => v.checked || v.confidence >= SURE);
  if (!ok.length) return null;
  const cards = ok
    .map((v): DayCard => ({ ...v, group, name, key: v.cardKey ?? `${group}|${v.start}|${v.cameras.join('+')}`, kinds: null }))
    .sort((a, b) => (a.start < b.start ? 1 : a.start > b.start ? -1 : 0));
  return { group, title: `${name} visits`, noun: nounOf(name), cards, skipped: all.length - ok.length };
}

/** Bucks, then the animals that aren't deer or "other", fewest visits first. Empty when there is nothing to show. */
export function galleries(s: Season | null | undefined): Gallery[] {
  if (!s || !s.log || typeof s.log !== 'object') return [];
  const rare = (Array.isArray(s.groups) ? s.groups : [])
    .filter((g) => !COMMON.includes(g) && Array.isArray(s.log[g]))
    .sort((a, b) => s.log[a].length - s.log[b].length);
  const order = [...(Array.isArray(s.log.buck) ? ['buck'] : []), ...rare];
  return order.map((g) => galleryOf(s, g)).filter((g): g is Gallery => g !== null);
}

/** "3 visits left out: the computer wasn’t sure they were bucks." */
export function skippedLine(g: Pick<Gallery, 'skipped' | 'noun'>): string {
  if (g.skipped <= 0) return '';
  const many = g.skipped > 1;
  const plural = /(s|x|ch|sh)$/.test(g.noun) ? `${g.noun}es` : g.noun.endsWith('y') && !/[aeiou]y$/.test(g.noun) ? `${g.noun.slice(0, -1)}ies` : `${g.noun}s`;
  return `${g.skipped} ${many ? 'visits' : 'visit'} left out: the computer wasn’t sure ${many ? `they were ${plural}` : `it was a ${g.noun}`}.`;
}
