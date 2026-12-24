/** Glove-sized targets and readable labels: the CSS floors the usability review asked for. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const src = (p: string) => readFileSync(resolve(__dirname, '../../src', p), 'utf8');
const rule = (css: string, sel: string) => css.slice(css.indexOf(`${sel} {`), css.indexOf('}', css.indexOf(`${sel} {`)));

test('the map toolbar buttons are at least 44 px tall, with 12 px labels', () => {
  const r = rule(src('components/MapToolbar.vue'), '.tool');
  expect(r).toMatch(/min-height: (4[4-9]|5\d)px/);
  expect(r).toContain('font-size: 12px');
});

test('chips, the GPS pill, the map pills and the Spots list buttons are at least 44 px', () => {
  expect(rule(src('components/ui/UiChip.vue'), '.chip')).toContain('min-height: 44px');
  expect(rule(src('components/GpsMeter.vue'), '.gps')).toContain('min-height: 44px');
  expect(rule(src('views/MapPage.vue'), '.pill')).toContain('min-height: 44px');
  expect(rule(src('views/WaypointsPage.vue'), '.go')).toMatch(/min-height: (4[4-9]|5\d)px/);
});

test('row buttons on Tracks, Areas & lines and the Copy buttons on Photos & storage are at least 44 px (A33)', () => {
  const big = /min-height: (4[4-9]|5\d)px/;
  const wide = /min-width: (4[4-9]|5\d)px/;
  for (const [file, sel] of [['views/TracksPage.vue', '.more'], ['views/AreasPage.vue', '.go'], ['views/ForecastStoragePage.vue', '.copy'], ['views/WaypointsPage.vue', '.go']]) {
    expect(rule(src(file), sel)).toMatch(big);
    expect(rule(src(file), sel)).toMatch(wide);
  }
  expect(rule(src('views/TracksPage.vue'), '.onmap')).toMatch(wide);
});

test('spot labels on the map are 12 px (13 px when selected)', () => {
  const css = src('map/markers.css');
  expect(rule(css, '.wp-label')).toContain('font-size: 12px');
  expect(rule(css, '.wp-marker.selected .wp-label')).toContain('font-size: 13px');
});

test('contrast: the nav banner is a dark blaze orange and dark mode has a lighter green for text on cards', () => {
  expect(src('components/NavBanner.vue')).toContain('background: #c2410c;');
  const theme = src('theme/app.css');
  expect(theme).toContain('--ch-brand-ink: #8cc799;');
  expect(rule(src('components/SpotCard.vue'), '.act')).toContain('color: var(--ch-brand-ink)');
});

test('switches and card close buttons are at least 44 px to tap', () => {
  expect(rule(src('components/ui/UiSwitch.vue'), '.switch')).toContain('padding: 8px 0');
  const r = rule(src('theme/app.css'), '.icon-btn');
  expect(r).toContain('min-width: 44px');
  expect(r).toContain('min-height: 44px');
});
