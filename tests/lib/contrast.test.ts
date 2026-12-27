/** Words and the edges of fields stay readable: 4.5:1 for text, 3:1 for a field's edge, in light and dark. */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const css = readFileSync('src/theme/app.css', 'utf8');
const block = (start: string) => css.slice(css.indexOf(start), css.indexOf('}', css.indexOf(start)));
const vars = (b: string) => Object.fromEntries([...b.matchAll(/(--[\w-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]));
const light = vars(block(':root {'));
const themes = { light, dark: { ...light, ...vars(block('html.ion-palette-dark,')) } };

const lum = (hex: string) =>
  [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? sources(p) : /\.(vue|css)$/.test(p) ? [p] : [];
  });
}

describe.each(Object.entries(themes))('%s', (_name, t) => {
  test.each([
    ['--ch-ink', '--ch-bg'],
    ['--ch-ink', '--ch-card'],
    ['--ch-ink', '--ch-soft'],
    ['--ch-sub', '--ch-bg'],
    ['--ch-sub', '--ch-card'],
    ['--ch-brand-ink', '--ch-bg'],
    ['--ch-brand-ink', '--ch-card'],
    ['--ch-danger', '--ch-card'],
    ['--ch-danger-ink', '--ch-danger-soft'],
  ])('text %s on %s', (fg, bg) => {
    expect(ratio(t[fg], t[bg])).toBeGreaterThanOrEqual(4.5);
  });
  test.each(['--ch-bg', '--ch-card'])('the edge of a field on %s', (bg) => {
    expect(ratio(t['--ch-field'], t[bg])).toBeGreaterThanOrEqual(3);
  });
});

test('red words on a red panel use the red made for it', () => {
  for (const f of sources('src/views')) expect(readFileSync(f, 'utf8'), f).not.toMatch(/--ch-danger-soft\);\s+color: var\(--ch-danger\)/);
});

test('the server’s own screens: fields have the edge made for them, and green words the green made for them', () => {
  for (const f of sources('src/server')) {
    const s = readFileSync(f, 'utf8');
    for (const [, sel, body] of s.slice(s.indexOf('<style')).matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
      if (/\b(select|input|textarea)\b|\.pick\b|\.wide\b/.test(sel)) expect(body, `${f} ${sel}`).not.toMatch(/border: [^;]*--ch-line/);
      expect(body, `${f} ${sel}`).not.toMatch(/(^|[^-])color: var\(--ch-brand\)/);
      if (/background: var\(--ch-(control|soft|soft-2|danger-soft)\)/.test(body)) expect(body, `${f} ${sel}`).not.toMatch(/(^|[^-])color: var\(--ch-danger\)/);
    }
  }
});

test('a scoped :global(…) takes the whole selector (Vue drops what follows it, and the rule would hit the whole page)', () => {
  for (const f of sources('src')) expect(readFileSync(f, 'utf8'), f).not.toMatch(/:global\([^)]*\)[ \t]+[.#\w[]/);
});

test('lines of text grow with the phone’s text size: no line height in px (map labels aside)', () => {
  for (const f of sources('src').filter((x) => !x.endsWith('markers.css'))) expect(readFileSync(f, 'utf8'), f).not.toMatch(/line-height: *\d+px/);
});

describe('large text (200%) on a phone', () => {
  const rule = (f: string, sel: string) => {
    const s = readFileSync(f, 'utf8');
    const i = s.indexOf(`\n${sel} {`);
    expect(i, `${f} ${sel}`).toBeGreaterThan(0);
    return s.slice(i, s.indexOf('}', i));
  };
  test('calendar squares grow with their numbers', () => {
    expect(rule('src/components/SeasonCalendar.vue', '.cd')).toMatch(/min-height: max\(48px, [\d.]+ch\)/);
  });
  test('the hours over the deer times line up with the days\u2019 dots, both as wide as the day names', () => {
    const f = 'src/components/DeerTimes.vue';
    expect(rule(f, '.dt-axis')).toContain('0 6px 0 max(52px, 7.2ch)');
    expect(rule(f, '.dt-day')).toContain('width: max(52px, 7.2ch)');
  });
  test('Morning and Evening stay in one piece beside their number', () => {
    expect(rule('src/components/MovingTimes.vue', '.mv-body')).toContain('min-width: min-content');
  });
});

describe('Forecast header with large text', () => {
  it('the title keeps its room, and the buttons wrap only when they do not fit (no fixed width that wraps them early)', () => {
    const page = readFileSync('src/views/ForecastPage.vue', 'utf8');
    expect(page).toMatch(/\.two-actions :deep\(ion-title\) \{\s*min-width: calc\(min\(4\.4em, 28\.2vw\) \+ 16px\);/);
    const buttons = page.match(/\.two-actions :deep\(ion-buttons\[slot='end'\]\) \{[^}]*\}/)![0];
    expect(buttons).toContain('flex-wrap: wrap');
    expect(buttons).not.toContain('max-width');
  });
});

describe('the photo viewer, over a white photo (the hardest one to read on)', () => {
  const css = readFileSync('src/components/PhotoViewer.vue', 'utf8');
  const rule = (sel: string) => css.slice(css.indexOf(`\n${sel} {`), css.indexOf('}', css.indexOf(`\n${sel} {`)));
  /** The gray that a see-through black makes of white. */
  const onWhite = (b: string) => {
    const a = Number(/rgba\(0, 0, 0, ([\d.]+)\)/.exec(b)![1]);
    return `#${Math.round(255 * (1 - a)).toString(16).padStart(2, '0').repeat(3)}`;
  };
  test.each([
    ['.count', '#eeeeee'],
    ['.visits', '#eeeeee'],
    ['.x,\n.nav', '#ffffff'],
    ['.cap', '#eeeeee'],
    ['.cap', /\n\.hint \{\s+color: (#\w{6})/.exec(css)![1]],
  ])('%s', (sel, color) => {
    expect(ratio(color, onWhite(rule(sel)))).toBeGreaterThanOrEqual(4.5);
  });
  test('with large text ‹ and › move up, clear of the words and the row of buttons', () => {
    expect(css).toContain('top: min(50%, 100% - 16em)');
  });
  test('the dark behind the caption is full before its first line', () => {
    const pad = Number(/padding: (\d+)px/.exec(rule('.cap'))![1]);
    expect(Number(/0\.\d+\) (\d+)px\)/.exec(rule('.cap'))![1])).toBeLessThanOrEqual(pad);
  });
});
