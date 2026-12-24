/**
 * Coming back to the app (from another app, the lock screen or Recents) must never leave a black or empty screen.
 * Reported on an Android phone: Forecast open, switch to another app, come back, black screen. Some phones hand back a
 * WebView that draws nothing until something on the page changes, and a screen whose page transition was cut short by
 * the switch can be left hidden. So on every return:
 *  - the page is made to draw again (a one-frame style change, and a resize for the map and Ionic to measure again);
 *  - a screen left hidden or see-through by a cut-short transition is shown again.
 * The map checks its own WebGL drawing surface on return too (map/glRecovery.ts), and Android rebuilds the screen if
 * the page's renderer was stopped while away (MainActivity.java). Uses @capacitor/app (already in the app), plus the
 * browser's own visibilitychange and pageshow events for the web app.
 */
import { App } from '@capacitor/app';

/** How long after the return before a hidden screen counts as stuck: well past Ionic's page transition (~300 ms). */
export const STUCK_AFTER_MS = 700;
/** Several return signals arrive together (resume, visibilitychange, pageshow): one recovery for all of them. */
export const RESUME_DEBOUNCE_MS = 150;

const REPAINT_CLASS = 'ch-repaint';

/** The screen each router outlet is showing: its last page that isn't hidden, else its last page. */
export function topPage(outlet: Element): HTMLElement | null {
  const pages = Array.from(outlet.children).filter((c): c is HTMLElement => c instanceof HTMLElement && c.classList.contains('ion-page'));
  if (!pages.length) return null;
  return [...pages].reverse().find((p) => !p.classList.contains('ion-page-hidden')) ?? pages[pages.length - 1];
}

/**
 * Show again a screen that a cut-short transition left hidden (`ion-page-hidden`), see-through (`ion-page-invisible`,
 * or an opacity of about 0 left inline). Only the top screen of each outlet. Returns how many were fixed.
 */
export function unstickPages(doc: Document = document): number {
  let fixed = 0;
  for (const outlet of Array.from(doc.querySelectorAll('ion-router-outlet'))) {
    const page = topPage(outlet);
    if (!page) continue;
    let changed = false;
    for (const cls of ['ion-page-hidden', 'ion-page-invisible']) {
      if (page.classList.contains(cls)) {
        page.classList.remove(cls);
        changed = true;
      }
    }
    if (page.style.opacity !== '' && Number(page.style.opacity) < 0.1) {
      page.style.removeProperty('opacity');
      page.style.removeProperty('transform');
      changed = true;
    }
    if (page.getAttribute('aria-hidden') === 'true') {
      page.removeAttribute('aria-hidden');
      changed = true;
    }
    if (changed) fixed++;
  }
  return fixed;
}

/**
 * Make the WebView draw the page again: a style change for two frames (opacity 0.999 on <body>, which redraws everything
 * without moving anything), and a resize event so the map and Ionic measure again.
 */
export function repaint(win: Window = window): Promise<void> {
  const root = win.document.documentElement;
  root.classList.add(REPAINT_CLASS);
  // read layout once so the change isn't merged away
  void root.offsetHeight;
  return new Promise((resolve) => {
    const raf = win.requestAnimationFrame?.bind(win) ?? ((cb: FrameRequestCallback) => win.setTimeout(() => cb(0), 16));
    raf(() =>
      raf(() => {
        root.classList.remove(REPAINT_CLASS);
        win.dispatchEvent(new Event('resize'));
        resolve();
      }),
    );
  });
}

type Unsubscribe = () => void;

/**
 * Calls `cb` once each time the app comes back to the front: Capacitor's `resume` (Android), the page becoming visible
 * again, or the page coming back from the browser's back/forward cache. Several of these arrive together: one call.
 */
export function onAppResume(cb: () => void, opts: { win?: Window; debounceMs?: number } = {}): Unsubscribe {
  const win = opts.win ?? window;
  const doc = win.document;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  const fire = () => {
    if (stopped || doc.visibilityState === 'hidden') return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      if (!stopped) cb();
    }, opts.debounceMs ?? RESUME_DEBOUNCE_MS);
  };
  const onVisibility = () => {
    if (doc.visibilityState === 'visible') fire();
  };
  const onPageShow = (e: Event) => {
    if ((e as PageTransitionEvent).persisted) fire();
  };
  doc.addEventListener('visibilitychange', onVisibility);
  win.addEventListener('pageshow', onPageShow);
  let handle: { remove: () => Promise<void> } | null = null;
  App.addListener('resume', fire)
    .then((h) => {
      if (stopped) void h.remove();
      else handle = h;
    })
    .catch(() => {});
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    doc.removeEventListener('visibilitychange', onVisibility);
    win.removeEventListener('pageshow', onPageShow);
    void handle?.remove();
  };
}

/** What runs on each return: draw again now, and show a stuck screen once transitions have had time to end. */
export async function recover(win: Window = window, stuckAfterMs = STUCK_AFTER_MS): Promise<void> {
  await repaint(win);
  await new Promise((r) => win.setTimeout(r, stuckAfterMs));
  if (unstickPages(win.document)) await repaint(win);
}

let installed: Unsubscribe | null = null;
/** Once, at startup (main.ts). */
export function installResumeRecovery(win: Window = window): Unsubscribe {
  if (installed) return installed;
  const stop = onAppResume(() => void recover(win), { win });
  installed = () => {
    stop();
    installed = null;
  };
  return installed;
}
