// Tap a How-to picture to see it full screen and zoom in: the app's How-to screen (src/lib/imageZoom.js) and the docs
// website (tools/docs/zoom.js, shared with the forecast). Pinch, double-tap and the wheel zoom, drag pans, ✕ / Escape /
// Back close.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clampPan, enableImageZoom, MAX_SCALE, openImageZoom, TAP_SCALE, zoomAround } from '../../src/lib/imageZoom.js';

const viewer = () => document.querySelector('.hz-viewer') as HTMLElement | null;
const ptr = (el: Element, type: string, id: number, x: number, y: number) =>
  el.dispatchEvent(new PointerEvent(type, { pointerId: id, clientX: x, clientY: y, bubbles: true }));
// happy-dom's window is 1024×768; with no picture size known, the picture is fitted to it
const VW = window.innerWidth;
const VH = window.innerHeight;

afterEach(() => {
  document.querySelectorAll('.hz-viewer').forEach((e) => e.remove());
  document.body.innerHTML = '';
  document.documentElement.style.overflow = '';
});

describe('the zoom math', () => {
  test('a picture smaller than the view is centered; a bigger one leaves no gap at its edges', () => {
    expect(clampPan({ x: 50, y: -40 }, 200, 100, 400, 300)).toEqual({ x: 100, y: 100 });
    expect(clampPan({ x: 50, y: 10 }, 800, 600, 400, 300)).toEqual({ x: 0, y: 0 });
    expect(clampPan({ x: -900, y: -900 }, 800, 600, 400, 300)).toEqual({ x: -400, y: -300 });
    expect(clampPan({ x: -100, y: -50 }, 800, 600, 400, 300)).toEqual({ x: -100, y: -50 });
  });
  test('zooming keeps the picture point under the fingers in place', () => {
    const st = { s: 1, x: 10, y: 20 };
    const z = zoomAround(st, 2, 110, 120);
    // the point under (110, 120) was (100, 100) in the picture, and is still under it
    expect(z).toEqual({ s: 2, x: 110 - 100 * 2, y: 120 - 100 * 2 });
  });
});

describe('the full-screen picture', () => {
  test('opens on a tap, with a clear ✕ that closes it and gives the page back its scrolling', () => {
    document.body.innerHTML = '<main><p><img src="/howto/a.webp" alt="The Spots list"></p></main>';
    enableImageZoom(document.querySelector('main')!);
    const img = document.querySelector('main img') as HTMLImageElement;
    expect(img.classList.contains('hz-zoomable')).toBe(true);
    expect(img.getAttribute('role')).toBe('button');
    img.click();
    const v = viewer()!;
    expect(v).toBeTruthy();
    expect(v.getAttribute('role')).toBe('dialog');
    expect(v.querySelector('img')!.getAttribute('src')).toMatch(/\/howto\/a\.webp$/);
    expect(document.documentElement.style.overflow).toBe('hidden');
    const x = v.querySelector('button.hz-x') as HTMLButtonElement;
    expect(x.getAttribute('aria-label')).toBe('Close picture');
    expect(x.textContent).toBe('✕');
    expect(document.activeElement).toBe(x);
    x.click();
    expect(viewer()).toBeNull();
    expect(document.documentElement.style.overflow).toBe('');
  });

  test('a picture inside a link is left to the link; Enter opens a picture from the keyboard', () => {
    document.body.innerHTML = '<main><a href="#x"><img src="/l.webp" alt=""></a><img id="k" src="/k.webp" alt="K"></main>';
    enableImageZoom(document.querySelector('main')!);
    (document.querySelector('a img') as HTMLElement).click();
    expect(viewer()).toBeNull();
    document.getElementById('k')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(viewer()).toBeTruthy();
  });

  test('Escape closes it', () => {
    const z = openImageZoom('/a.webp', 'A');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(z.isOpen()).toBe(false);
    expect(viewer()).toBeNull();
  });

  test('double-tap zooms in around the tap, a second double-tap zooms back out', () => {
    const z = openImageZoom('/a.webp', 'A');
    const v = viewer()!;
    expect(z.state().s).toBe(1);
    for (let i = 0; i < 2; i++) {
      ptr(v, 'pointerdown', 1, 300, 200);
      ptr(v, 'pointerup', 1, 300, 200);
    }
    expect(z.state().s).toBe(TAP_SCALE);
    // the picture point that was under the tap is still under it
    expect(z.state().x).toBeCloseTo(300 - 300 * TAP_SCALE, 5);
    for (let i = 0; i < 2; i++) {
      ptr(v, 'pointerdown', 1, 300, 200);
      ptr(v, 'pointerup', 1, 300, 200);
    }
    expect(z.state()).toEqual({ s: 1, x: 0, y: 0 });
    z.close();
  });

  test('pinch zooms (never past the most, never smaller than fitted) and one finger drags when zoomed in', () => {
    const z = openImageZoom('/a.webp', 'A');
    const v = viewer()!;
    ptr(v, 'pointerdown', 1, 400, 384);
    ptr(v, 'pointerdown', 2, 600, 384);
    ptr(v, 'pointermove', 2, 800, 384); // fingers twice as far apart, around the middle
    expect(z.state().s).toBeCloseTo(2, 5);
    ptr(v, 'pointermove', 1, -2000, 384);
    expect(z.state().s).toBe(MAX_SCALE);
    ptr(v, 'pointermove', 1, 790, 384);
    expect(z.state().s).toBe(1);
    ptr(v, 'pointermove', 1, 200, 384);
    ptr(v, 'pointerup', 1, 200, 384);
    ptr(v, 'pointerup', 2, 800, 384);
    const s = z.state();
    expect(s.s).toBeCloseTo(3, 5);
    // drag: the picture follows the finger, but no further than its edges
    ptr(v, 'pointerdown', 3, 500, 400);
    ptr(v, 'pointermove', 3, 560, 380);
    expect(z.state().x).toBeCloseTo(Math.min(0, s.x + 60), 5);
    expect(z.state().y).toBeCloseTo(Math.max(VH - VH * s.s, s.y - 20), 5);
    ptr(v, 'pointermove', 3, 50000, 50000);
    expect(z.state()).toMatchObject({ x: 0, y: 0 });
    ptr(v, 'pointerup', 3, 50000, 50000);
    // the wheel zooms too
    v.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, clientX: VW / 2, clientY: VH / 2, bubbles: true, cancelable: true }));
    expect(z.state().s).toBeCloseTo(s.s / 1.2, 5);
    z.close();
  });

  test('on the website, Back closes the picture (not the page), and ✕ takes the history entry back off', async () => {
    const start = history.length;
    const back = vi.spyOn(history, 'back');
    const z = openImageZoom('/a.webp', 'A', { history: true });
    expect(history.length).toBe(start + 1);
    expect(history.state).toMatchObject({ hzOpen: true });
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(z.isOpen()).toBe(false);
    expect(back).not.toHaveBeenCalled();
    const z2 = openImageZoom('/a.webp', 'A', { history: true, onClose: vi.fn() });
    (viewer()!.querySelector('.hz-x') as HTMLElement).click();
    expect(z2.isOpen()).toBe(false);
    expect(back).toHaveBeenCalledTimes(1);
    back.mockRestore();
  });
});

describe('the docs website', () => {
  test('every page loads the shared zoom (tools/docs/zoom.js), and the build copies it', async () => {
    const { buildSite } = await import('../../tools/docs/build.mjs');
    const { loadDocs } = await import('../../tools/docs/lib.mjs');
    const dir = mkdtempSync(join(tmpdir(), 'ch-site-'));
    try {
      buildSite(loadDocs(process.cwd()), dir);
      expect(readFileSync(join(dir, 'zoom.js'), 'utf8')).toBe(readFileSync('tools/docs/zoom.js', 'utf8'));
      const home = readFileSync(join(dir, 'index.html'), 'utf8');
      expect(home).toContain('<script src="zoom.js" defer></script>');
      const page = readFileSync(join(dir, 'howto/add-a-spot.html'), 'utf8');
      expect(page).toContain('<script src="../zoom.js" defer></script>');
      expect(page).toMatch(/<img [^>]*src="\.\.\/images\//);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test('the hint sits on a dark chip (white text), readable over a light picture', () => {
  openImageZoom('/a.webp', 'A').close();
  const css = document.getElementById('hz-style')!.textContent!;
  const rule = /\.hz-viewer \.hz-hint \{([^}]*)\}/.exec(css)![1];
  expect(rule).toContain('color: #fff');
  expect(rule).toMatch(/background: rgba\(0, 0, 0, 0\.[7-9]\d*\)/);
  expect(rule).toContain('border-radius');
});

test('say: words at the bottom while it loads or when it can’t be opened, then the hint again; Tab stays on the ✕', () => {
  document.body.innerHTML = '<button id="behind">b</button>';
  const v = openImageZoom('/small.jpg', 'A');
  const hint = viewer()!.querySelector('.hz-hint')!;
  const how = hint.textContent;
  v.say('Can’t be opened');
  expect(hint.textContent).toBe('Can’t be opened');
  expect(hint.getAttribute('role')).toBe('status');
  v.say('');
  expect(hint.textContent).toBe(how);
  document.getElementById('behind')!.focus();
  const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
  document.dispatchEvent(tab);
  expect(tab.defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(viewer()!.querySelector('.hz-x'));
  v.close();
});

test('show: another picture takes its place, fitted again; the viewer stays open', () => {
  const v = openImageZoom('/small.jpg', 'A');
  const img = viewer()!.querySelector('img')!;
  Object.defineProperty(img, 'naturalWidth', { value: 4000, configurable: true });
  Object.defineProperty(img, 'naturalHeight', { value: 2000, configurable: true });
  v.show('/large.jpg');
  img.dispatchEvent(new Event('load'));
  expect(img.getAttribute('src')).toBe('/large.jpg');
  expect(document.querySelectorAll('.hz-viewer')).toHaveLength(1);
  expect(v.state().s).toBe(1);
  expect(img.style.width).toBe(`${Math.min(VW, VH * 2)}px`);
  v.close();
  expect(viewer()).toBeNull();
});
