// Reported on Android: Forecast open, switch to another app, come back, black screen. Back in the app, the page must be
// drawn again, a screen a cut-short transition left hidden must show again, and the map's WebGL surface must be
// redrawn or got back (map/glRecovery.ts).
import { readFileSync } from 'node:fs';

const resumeListeners: Array<() => void> = [];
vi.mock('@capacitor/app', () => ({
  App: {
    addListener: vi.fn(async (ev: string, cb: () => void) => {
      if (ev === 'resume') resumeListeners.push(cb);
      return { remove: async () => void resumeListeners.splice(resumeListeners.indexOf(cb), 1) };
    }),
  },
}));

import { onAppResume, recover, repaint, topPage, unstickPages } from '../../src/lib/resumeRecovery';
import { reloadOnce, watchMapContext } from '../../src/map/glRecovery';

function setVisibility(v: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { value: v, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}

function outletWith(...pages: string[]) {
  document.body.innerHTML = `<ion-router-outlet>${pages.map((c, i) => `<div id="p${i}" class="ion-page ${c}"></div>`).join('')}</ion-router-outlet>`;
  return document.querySelector('ion-router-outlet')!;
}

afterEach(() => {
  vi.useRealTimers();
  setVisibility('visible');
  document.body.innerHTML = '';
});

describe('topPage', () => {
  test('the last page that is not hidden (the map stays under Forecast, hidden)', () => {
    const o = outletWith('ion-page-hidden', '');
    expect(topPage(o)!.id).toBe('p1');
  });
  test('all hidden: the last one', () => {
    const o = outletWith('ion-page-hidden', 'ion-page-hidden');
    expect(topPage(o)!.id).toBe('p1');
  });
  test('no pages: none', () => {
    document.body.innerHTML = '<ion-router-outlet></ion-router-outlet>';
    expect(topPage(document.querySelector('ion-router-outlet')!)).toBeNull();
  });
});

describe('unstickPages', () => {
  test('shows again a top screen left see-through by a cut-short transition', () => {
    outletWith('ion-page-hidden', 'ion-page-invisible');
    expect(unstickPages()).toBe(1);
    expect(document.getElementById('p1')!.classList.contains('ion-page-invisible')).toBe(false);
    // the screen underneath stays hidden
    expect(document.getElementById('p0')!.classList.contains('ion-page-hidden')).toBe(true);
  });

  test('every screen hidden (nothing on show, only the dark background): the top one shows again', () => {
    outletWith('ion-page-hidden', 'ion-page-hidden');
    document.getElementById('p1')!.setAttribute('aria-hidden', 'true');
    expect(unstickPages()).toBe(1);
    const p = document.getElementById('p1')!;
    expect(p.classList.contains('ion-page-hidden')).toBe(false);
    expect(p.hasAttribute('aria-hidden')).toBe(false);
    expect(document.getElementById('p0')!.classList.contains('ion-page-hidden')).toBe(true);
  });

  test('an opacity of about 0 left inline by an animation is cleared', () => {
    outletWith('ion-page-hidden', '');
    const p = document.getElementById('p1')!;
    p.style.opacity = '0.01';
    p.style.transform = 'translateY(40px)';
    expect(unstickPages()).toBe(1);
    expect(p.style.opacity).toBe('');
    expect(p.style.transform).toBe('');
  });

  test('a screen showing normally is left alone', () => {
    outletWith('ion-page-hidden', '');
    document.getElementById('p1')!.style.opacity = '1';
    expect(unstickPages()).toBe(0);
    expect(document.getElementById('p1')!.style.opacity).toBe('1');
  });
});

describe('repaint', () => {
  test('a one-frame style change, then a resize for the map and Ionic', async () => {
    const resized = vi.fn();
    window.addEventListener('resize', resized);
    const p = repaint();
    expect(document.documentElement.classList.contains('ch-repaint')).toBe(true);
    await p;
    expect(document.documentElement.classList.contains('ch-repaint')).toBe(false);
    expect(resized).toHaveBeenCalledTimes(1);
    window.removeEventListener('resize', resized);
  });

  test('the style change is in the app CSS, and only redraws (no layout change)', () => {
    const css = readFileSync('src/theme/app.css', 'utf8');
    expect(css).toMatch(/html\.ch-repaint body\s*\{\s*opacity:\s*0\.999;\s*\}/);
  });

  test('installed at startup', () => {
    const main = readFileSync('src/main.ts', 'utf8');
    expect(main).toMatch(/installResumeRecovery\(\)/);
  });
});

describe('recover', () => {
  test('back in the app with Forecast stuck invisible: it shows again', async () => {
    outletWith('ion-page-hidden', 'ion-page-invisible');
    await recover(window, 5);
    expect(document.getElementById('p1')!.classList.contains('ion-page-invisible')).toBe(false);
  });
});

describe('onAppResume', () => {
  test('Android resume, the page shown again and a back/forward cache return: one call for signals that come together', async () => {
    vi.useFakeTimers();
    const cb = vi.fn();
    const stop = onAppResume(cb, { debounceMs: 50 });
    await vi.waitFor(() => expect(resumeListeners.length).toBeGreaterThan(0));
    setVisibility('hidden');
    setVisibility('visible');
    resumeListeners.at(-1)!();
    const ev = new Event('pageshow') as PageTransitionEvent;
    Object.defineProperty(ev, 'persisted', { value: true });
    window.dispatchEvent(ev);
    vi.advanceTimersByTime(60);
    expect(cb).toHaveBeenCalledTimes(1);
    // a later return: called again
    setVisibility('hidden');
    setVisibility('visible');
    vi.advanceTimersByTime(60);
    expect(cb).toHaveBeenCalledTimes(2);
    stop();
    setVisibility('hidden');
    setVisibility('visible');
    vi.advanceTimersByTime(60);
    expect(cb).toHaveBeenCalledTimes(2);
  });

  test('not while the page is hidden, and not for a normal page load', () => {
    vi.useFakeTimers();
    const cb = vi.fn();
    const stop = onAppResume(cb, { debounceMs: 10 });
    setVisibility('hidden');
    window.dispatchEvent(new Event('pageshow')); // not persisted
    vi.advanceTimersByTime(20);
    expect(cb).not.toHaveBeenCalled();
    stop();
  });
});

// ------------------------------------------------------------------------------------------------- the map's WebGL
function fakeMap(opts: { lost?: boolean; ext?: boolean } = {}) {
  const canvas = document.createElement('canvas');
  const state = { lost: !!opts.lost };
  const ext = { restoreContext: vi.fn(), loseContext: vi.fn() };
  const gl = { isContextLost: () => state.lost, getExtension: (n: string) => (opts.ext !== false && n === 'WEBGL_lose_context' ? ext : null) };
  (canvas as any).getContext = (kind: string) => (kind === 'webgl2' ? gl : null);
  const map = { getCanvas: () => canvas, resize: vi.fn(), triggerRepaint: vi.fn() };
  return { map: map as any, canvas, state, ext };
}

describe('watchMapContext', () => {
  test('surface still there: the map on screen is measured and redrawn', () => {
    const { map } = fakeMap();
    const w = watchMapContext(map, { onScreen: () => true, giveUp: vi.fn() });
    w.check();
    expect(map.resize).toHaveBeenCalled();
    expect(map.triggerRepaint).toHaveBeenCalled();
    w.stop();
  });

  test('surface still there, map under Forecast: nothing (it measures when its screen shows)', () => {
    const { map } = fakeMap();
    const w = watchMapContext(map, { onScreen: () => false, giveUp: vi.fn() });
    w.check();
    expect(map.resize).not.toHaveBeenCalled();
    w.stop();
  });

  test('surface lost while away: asked back, and the map redraws when it comes back', () => {
    vi.useFakeTimers();
    const { map, canvas, state, ext } = fakeMap();
    const giveUp = vi.fn();
    const w = watchMapContext(map, { onScreen: () => true, giveUp, waitMs: 100 });
    state.lost = true;
    canvas.dispatchEvent(new Event('webglcontextlost'));
    expect(w.lost).toBe(true);
    w.check();
    expect(ext.restoreContext).toHaveBeenCalledTimes(1);
    state.lost = false;
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    expect(w.lost).toBe(false);
    expect(map.triggerRepaint).toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(giveUp).not.toHaveBeenCalled();
    w.stop();
  });

  test('never comes back while the map is on screen: gives up (the app reloads) instead of a blank map', () => {
    vi.useFakeTimers();
    const { map, canvas, state } = fakeMap();
    const giveUp = vi.fn();
    const w = watchMapContext(map, { onScreen: () => true, giveUp, waitMs: 100 });
    state.lost = true;
    canvas.dispatchEvent(new Event('webglcontextlost'));
    w.check();
    w.check(); // a second return while waiting: one wait
    vi.advanceTimersByTime(150);
    expect(giveUp).toHaveBeenCalledTimes(1);
    w.stop();
  });

  test('never comes back but the map is under another screen: waits for the map screen to show', () => {
    vi.useFakeTimers();
    const { map, canvas, state } = fakeMap();
    const giveUp = vi.fn();
    let showing = false;
    const w = watchMapContext(map, { onScreen: () => showing, giveUp, waitMs: 100 });
    state.lost = true;
    canvas.dispatchEvent(new Event('webglcontextlost'));
    w.check();
    vi.advanceTimersByTime(150);
    expect(giveUp).not.toHaveBeenCalled();
    showing = true;
    w.check(); // the map screen shows
    vi.advanceTimersByTime(150);
    expect(giveUp).toHaveBeenCalledTimes(1);
    w.stop();
  });

  test('a map without a canvas (test doubles) is fine', () => {
    const w = watchMapContext({ resize: vi.fn(), triggerRepaint: vi.fn() } as any, { onScreen: () => true, giveUp: vi.fn() });
    expect(() => w.check()).not.toThrow();
    w.stop();
  });

  test('wired into the map screen: on return to the app and when the map screen shows', () => {
    const page = readFileSync('src/views/MapPage.vue', 'utf8');
    expect(page).toMatch(/watchMapContext\(m,/);
    expect(page).toMatch(/onAppResume\(\(\) => \{\s*glWatch\?\.check\(\);/);
    expect(page).toMatch(/onIonViewDidEnter\(\(\) => \{[\s\S]*?glWatch\?\.check\(\);[\s\S]*?\}\);/);
    expect(page).toMatch(/glWatch\?\.stop\(\);/);
  });
});

describe('reloadOnce', () => {
  test('reloads once per session, never in a loop', () => {
    const store = new Map<string, string>();
    const s = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    const reload = vi.fn();
    expect(reloadOnce(s, reload)).toBe(true);
    expect(reloadOnce(s, reload)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
