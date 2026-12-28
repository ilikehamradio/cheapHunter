/** Toasts never cover the toolbar, a card, a panel or a footer's buttons: they show just above them. */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const create = vi.hoisted(() => vi.fn(async (_o: Record<string, unknown>) => ({ present: vi.fn() })));
vi.mock('@ionic/vue', () => ({ toastController: { create }, alertController: {}, actionSheetController: {} }));

import { presentToast, toast, toastAnchor } from '../../src/composables/dialogs';

/** An element with a fixed box (jsdom doesn't lay out). */
function boxed(tag: string, top: number, bottom: number, attrs: Record<string, string> = {}) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.getBoundingClientRect = () => ({ top, bottom, left: 0, right: 360, width: 360, height: bottom - top, x: 0, y: top, toJSON: () => ({}) });
  return el;
}

beforeEach(() => {
  document.body.innerHTML = '';
  create.mockClear();
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
});

describe('toastAnchor', () => {
  test('the map: above its bottom stack (toolbar, or a card or the measure panel over it)', () => {
    const page = boxed('div', 0, 800, { class: 'ion-page' });
    const bottom = boxed('div', 470, 800, { 'data-toast-anchor': '' }); // the measure panel's top
    page.append(bottom);
    document.body.append(page);
    expect(toastAnchor()).toBe(bottom);
  });
  test('the highest of several bars along the bottom wins; a bar higher up the screen is not one of them', () => {
    const page = boxed('div', 0, 800, { class: 'ion-page' });
    const toolbar = boxed('div', 700, 790, { 'data-toast-anchor': '' });
    const panel = boxed('div', 520, 800, { 'data-toast-anchor': '' });
    const high = boxed('ion-footer', 100, 160);
    page.append(toolbar, panel, high);
    document.body.append(page);
    expect(toastAnchor()).toBe(panel);
  });
  test('a page\'s footer buttons count; hidden pages (Ionic keeps them) and hidden bars don\'t', () => {
    const hidden = boxed('div', 0, 800, { class: 'ion-page ion-page-hidden' });
    hidden.append(boxed('div', 300, 800, { 'data-toast-anchor': '' }));
    const page = boxed('div', 0, 800, { class: 'ion-page' });
    const footer = boxed('ion-footer', 720, 800);
    page.append(footer, boxed('div', 0, 0, { 'data-toast-anchor': '' }));
    document.body.append(hidden, page);
    expect(toastAnchor()).toBe(footer);
  });
  test('a full-screen view over the page (a Gallery photo): above its own bar, not the bars under it', () => {
    const page = boxed('div', 0, 800, { class: 'ion-page' });
    page.append(boxed('ion-footer', 600, 800));
    const bar = boxed('div', 730, 800, { 'data-toast-over': '' });
    document.body.append(page, bar);
    expect(toastAnchor()).toBe(bar);
  });
  test('nothing at the bottom: no anchor (the toast keeps clear of the navigation bar itself)', () => {
    document.body.append(boxed('div', 0, 800, { class: 'ion-page' }));
    expect(toastAnchor()).toBeUndefined();
  });
});

describe('presentToast', () => {
  test('every toast sits above the bottom bars, at the bottom, with the shared look', async () => {
    const page = boxed('div', 0, 800, { class: 'ion-page' });
    const bottom = boxed('div', 690, 800, { 'data-toast-anchor': '' });
    page.append(bottom);
    document.body.append(page);
    await toast('Copied');
    expect(create.mock.calls[0][0]).toMatchObject({ message: 'Copied', position: 'bottom', positionAnchor: bottom, cssClass: ['ch-toast'] });
    await presentToast({ message: 'x', cssClass: 'extra' });
    expect(create.mock.calls[1][0]).toMatchObject({ cssClass: ['ch-toast', 'extra'] });
  });
  test('one shared rule: no toast is made anywhere else in the app', () => {
    const files: string[] = [];
    const walk = (d: string) => {
      for (const f of readdirSync(d)) {
        const p = join(d, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|vue)$/.test(f)) files.push(p);
      }
    };
    walk('src');
    const makers = files.filter((f) => /toastController|<ion-toast|IonToast/.test(readFileSync(f, 'utf8')));
    expect(makers).toEqual([join('src', 'composables', 'dialogs.ts')]);
  });
  test('the bottom stacks are marked: the map (toolbar, card, measure panel), the area frame panel, the camera picker', () => {
    expect(readFileSync('src/views/MapPage.vue', 'utf8')).toContain('<div ref="bottomEl" class="bottom" data-toast-anchor :style=');
    expect(readFileSync('src/components/AreaSelectPanel.vue', 'utf8')).toContain('<div class="panel" data-toast-anchor>');
    expect(readFileSync('src/components/CameraLinkPicker.vue', 'utf8')).toContain('<div ref="sheet" class="sheet" data-toast-anchor>');
  });
  test('readable in light and dark appearance: a dark backing, white text, a light green action (8:1), clear of the nav bar', () => {
    const css = readFileSync('src/theme/app.css', 'utf8');
    const block = css.slice(css.indexOf('ion-toast.ch-toast {'));
    expect(block).toMatch(/--background: #263238;/);
    expect(block).toMatch(/--color: #ffffff;/);
    expect(block).toMatch(/--button-color: #a5d6a7;/);
    expect(block).toMatch(/--ion-safe-area-bottom: max\(var\(--safe-area-inset-bottom, 0px\), env\(safe-area-inset-bottom, 0px\)\);/);
    // WCAG contrast of the action on the backing
    const lum = (hex: string) => {
      const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    const ratio = (lum('#a5d6a7') + 0.05) / (lum('#263238') + 0.05);
    expect(ratio).toBeGreaterThan(7);
  });
});

describe('the map credits', () => {
  test('a toast sits above the map credits\' ⓘ as well; credits hidden behind a card don\'t count', () => {
    const page = boxed('div', 0, 800, { class: 'ion-page' });
    const bottom = boxed('div', 700, 800, { 'data-toast-anchor': '' });
    const credits = boxed('div', 660, 694, { 'data-toast-anchor': '' });
    page.append(bottom, credits);
    document.body.append(page);
    expect(toastAnchor()).toBe(credits);
    credits.style.visibility = 'hidden';
    expect(toastAnchor()).toBe(bottom);
    expect(readFileSync('src/views/MapPage.vue', 'utf8')).toContain("querySelector(`.maplibregl-ctrl-${c}`)?.setAttribute('data-toast-anchor', '')");
  });
});
