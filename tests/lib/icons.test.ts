/**
 * Every icon name the app uses must be in the bundled registry (src/components/icons.ts),
 * or it silently falls back to a map pin. Scans the source for icon names.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ICONS } from '../../src/components/icons';
import { WAYPOINT_ICONS } from '../../src/lib/markups';
import { TRAVEL_MODES } from '../../src/lib/navigation';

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
    const notIcons = new Set(['viewport', 'format-detection', 'theme-color', 'v', 'actions', 'right', 'footer', 'more', 'overlay']);
    const missing = [...used].filter((n) => !notIcons.has(n) && !(n in ICONS));
    expect(used.size).toBeGreaterThan(40);
    expect(missing).toEqual([]);
  });
});

describe('iconDataUrl (action sheet row icons)', () => {
  test("a plain ;utf8, SVG that ion-icon parses without fetching (not URL-encoded, or it shows nothing)", async () => {
    const { iconDataUrl, iconPath } = await import('../../src/components/icons');
    const url = iconDataUrl('crosshairs-gps');
    expect(url.startsWith('data:image/svg+xml;utf8,<svg ')).toBe(true);
    expect(url).toContain(`d="${iconPath('crosshairs-gps')}"`);
    expect(url).toContain('fill="currentColor"');
    expect(url).not.toContain('%3C');
  });
});
