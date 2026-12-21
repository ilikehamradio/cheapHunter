// Dark appearance on Android: the area behind the system bars follows the page background (it stayed white, with
// white icons, on WebViews older than 140; found on an emulator).
import { readFileSync } from 'node:fs';

const calls = vi.hoisted(() => ({ style: [] as string[], bg: [] as string[] }));
vi.mock('@capacitor/core', async (orig) => ({
  ...(await orig<any>()),
  Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' },
  SystemBars: { setStyle: async (o: { style: string }) => void calls.style.push(o.style) },
  SystemBarsStyle: { Dark: 'DARK', Light: 'LIGHT' },
  registerPlugin: () => ({ set: async (o: { color: string }) => void calls.bg.push(o.color) }),
}));

import { settings } from '../../src/lib/settings';
import { barBackground, initTheme } from '../../src/lib/theme';
import { nextTick } from 'vue';

test('the bar background follows the appearance', async () => {
  settings.appearance = 'dark';
  initTheme();
  expect(calls.style.at(-1)).toBe('DARK');
  expect(calls.bg.at(-1)).toBe(barBackground(true));
  settings.appearance = 'light';
  await nextTick();
  expect(calls.style.at(-1)).toBe('LIGHT');
  expect(calls.bg.at(-1)).toBe(barBackground(false));
});

test("the colors are the page backgrounds in theme/app.css", () => {
  const css = readFileSync('src/theme/app.css', 'utf8');
  const light = /:root[^{]*\{[^}]*--ch-bg:\s*(#[0-9a-f]{6})/i.exec(css)?.[1];
  const dark = /ion-palette-dark[^{]*\{[^}]*--ch-bg:\s*(#[0-9a-f]{6})/i.exec(css)?.[1];
  expect(barBackground(false)).toBe(light);
  expect(barBackground(true)).toBe(dark);
});
