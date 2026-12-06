/**
 * Every MaterialCommunityIcons name the app uses must exist in the font, or it
 * renders as a "?" box at runtime with no error. Scans the source for icon names.
 */
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { WAYPOINT_ICONS } from '../../src/lib/markups';
import { buildLookups, parseMailing, parseOwner } from '../../src/lib/ownerLookup';

const glyphs: Record<string, number> = JSON.parse(
  readFileSync(require.resolve('@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/MaterialCommunityIcons.json'), 'utf8'),
);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(p) ? [p] : [];
  });
}

describe('icon names exist in MaterialCommunityIcons', () => {
  test('waypoint icons', () => {
    const missing = WAYPOINT_ICONS.map((i) => i.icon).filter((n) => !(n in glyphs));
    expect(missing).toEqual([]);
  });

  test('owner lookup link icons', () => {
    const groups = buildLookups({
      owner: parseOwner('SMITH JOHN & 2B HOLDINGS LLC'),
      place: parseMailing('1 A ST, SPARTA TN 38583'),
      record: { label: 'r', url: 'https://x' },
    });
    const all = [...groups, ...buildLookups({ owner: parseOwner('2B HOLDINGS LLC'), place: null })];
    const missing = all.flatMap((g) => g.links.map((l) => l.icon)).filter((n) => !(n in glyphs));
    expect(missing).toEqual([]);
  });

  test('every literal icon="…" / icon: \'…\' / name="…" in src', () => {
    const src = join(__dirname, '../../src');
    const used = new Set<string>();
    for (const f of files(src)) {
      const text = readFileSync(f, 'utf8');
      for (const m of text.matchAll(/\b(?:icon|name)=["']([a-z0-9-]+)["']/g)) used.add(m[1]);
      for (const m of text.matchAll(/\bicon:\s*'([a-z0-9-]+)'/g)) used.add(m[1]);
      for (const m of text.matchAll(/\?\s*'([a-z0-9]+(?:-[a-z0-9]+)+)'\s*:\s*'([a-z0-9]+(?:-[a-z0-9]+)+)'/g)) {
        used.add(m[1]);
        used.add(m[2]);
      }
    }
    // a few names= are not icons (e.g. Stack.Screen name="index"); only check plausible icon names
    const screens = new Set(readdirSync(join(src, 'app')).map((f) => f.replace(/\.tsx$/, '')));
    const missing = [...used].filter((n) => !screens.has(n) && !(n in glyphs));
    expect(used.size).toBeGreaterThan(40);
    expect(missing).toEqual([]);
  });
});
