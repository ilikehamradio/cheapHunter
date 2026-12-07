/**
 * Every icon name the app uses must be in the bundled registry (src/components/icons.ts),
 * or it silently falls back to a map pin. Scans the source for icon names.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ICONS } from '../../src/components/icons';
import { WAYPOINT_ICONS } from '../../src/lib/markups';
import { TRAVEL_MODES } from '../../src/lib/navigation';
import { buildLookups, parseMailing, parseOwner } from '../../src/lib/ownerLookup';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|vue)$/.test(p) ? [p] : [];
  });
}

describe('icon names exist in the bundled registry', () => {
  test('waypoint and travel-mode icons', () => {
    const names = [...WAYPOINT_ICONS.map((i) => i.icon), ...Object.values(TRAVEL_MODES).map((m) => m.icon)];
    expect(names.filter((n) => !(n in ICONS))).toEqual([]);
  });

  test('owner lookup link icons', () => {
    const groups = buildLookups({
      owner: parseOwner('SMITH JOHN & 2B HOLDINGS LLC'),
      place: parseMailing('1 A ST, SPARTA TN 38583'),
      record: { label: 'r', url: 'https://x' },
    });
    const all = [...groups, ...buildLookups({ owner: parseOwner('2B HOLDINGS LLC'), place: null })];
    expect(all.flatMap((g) => g.links.map((l) => l.icon)).filter((n) => !(n in ICONS))).toEqual([]);
  });

  test('every literal icon="…" / name="…" / icon: \'…\' / svg(\'…\') in src', () => {
    const used = new Set<string>();
    for (const f of files(join(__dirname, '../../src'))) {
      const text = readFileSync(f, 'utf8');
      for (const m of text.matchAll(/(?<![:\w-])(?:icon|name)=["']([a-z0-9-]+)["']/g)) used.add(m[1]);
      for (const m of text.matchAll(/\bicon:\s*'([a-z0-9-]+)'/g)) used.add(m[1]);
      for (const m of text.matchAll(/\bsvg\('([a-z0-9-]+)'/g)) used.add(m[1]);
      for (const m of text.matchAll(/\?\s*'([a-z0-9]+(?:-[a-z0-9]+)+)'\s*:\s*'([a-z0-9]+(?:-[a-z0-9]+)+)'/g)) {
        used.add(m[1]);
        used.add(m[2]);
      }
    }
    // a few name="…" are not icons (meta tags, slot names)
    const notIcons = new Set(['viewport', 'format-detection', 'theme-color', 'v', 'actions', 'right']);
    const missing = [...used].filter((n) => !notIcons.has(n) && !(n in ICONS));
    expect(used.size).toBeGreaterThan(40);
    expect(missing).toEqual([]);
  });
});
