// Tap a picture to see it full screen: pinch, double-tap or the mouse wheel to zoom, drag to look around, ✕ (or
// Escape, or Back) to close. The app's How-to screen (HowToPage.vue); the help website has its own (tools/docs/zoom.js,
// shared with the forecast). Plain JavaScript with no dependencies; nothing is fetched: it shows the picture already
// on the page.

/** The most a picture is enlarged. */
export const MAX_SCALE = 5;
/** A double tap zooms in this far, around the tap. */
export const TAP_SCALE = 2.5;

const STYLE_ID = 'hz-style';
const CSS = `
.hz-zoomable { cursor: zoom-in; }
.hz-viewer { position: fixed; inset: 0; z-index: 2147483000; background: rgba(0, 0, 0, 0.94); color: #eee;
  overflow: hidden; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
.hz-viewer img { position: absolute; left: 0; top: 0; max-width: none; max-height: none; margin: 0; border: 0;
  border-radius: 0; transform-origin: 0 0; will-change: transform; cursor: grab; }
.hz-viewer .hz-x { position: absolute; top: calc(env(safe-area-inset-top, 0px) + 10px); right: 10px; width: 48px; height: 48px;
  display: flex; align-items: center; justify-content: center; padding: 0; border: 2px solid rgba(255, 255, 255, 0.85);
  border-radius: 50%; background: rgba(0, 0, 0, 0.6); color: #fff; font: 700 24px/1 system-ui, sans-serif; cursor: pointer; }
.hz-viewer .hz-x:focus-visible { outline: 3px solid #ffeb3b; outline-offset: 2px; }
/* the hint on a dark chip, readable over a light picture */
.hz-viewer .hz-hint { position: absolute; left: 50%; bottom: calc(env(safe-area-inset-bottom, 0px) + 14px); transform: translateX(-50%);
  width: max-content; max-width: calc(100% - 24px); margin: 0; padding: 6px 12px; border-radius: 16px; text-align: center;
  pointer-events: none; font: 600 13px/1.4 system-ui, sans-serif; color: #fff; background: rgba(0, 0, 0, 0.72); }
`;

/**
 * The pan that keeps a picture `w`×`h` (on screen, already scaled) inside a `vw`×`vh` view: centered when it's
 * smaller than the view, else no gap at either edge.
 */
export function clampPan(t, w, h, vw, vh) {
  const fit = (p, size, view) => (size <= view ? (view - size) / 2 : Math.min(0, Math.max(view - size, p)));
  return { x: fit(t.x, w, vw), y: fit(t.y, h, vh) };
}

/** Scale `s` → `to` around the screen point (px, py), keeping the picture's point under it in place. */
export function zoomAround(st, to, px, py) {
  const k = to / st.s;
  return { s: to, x: px - (px - st.x) * k, y: py - (py - st.y) * k };
}

function addStyle(doc) {
  if (doc.getElementById(STYLE_ID)) return;
  const st = doc.createElement('style');
  st.id = STYLE_ID;
  st.textContent = CSS;
  doc.head.appendChild(st);
}

/**
 * Open a picture full screen. Options: `history` (the website): Back closes it (a history entry is added while it's
 * open); `onClose`: called once when it closes. Returns { el, close, show, say, state } (state: the current scale and pan).
 */
export function openImageZoom(src, alt = '', { history = false, onClose } = {}) {
  const doc = document;
  const win = doc.defaultView ?? window;
  addStyle(doc);
  const before = doc.activeElement;
  const el = doc.createElement('div');
  el.className = 'hz-viewer';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', alt ? `Picture: ${alt}` : 'Picture');
  const img = doc.createElement('img');
  img.src = src;
  img.alt = alt;
  img.draggable = false;
  const x = doc.createElement('button');
  x.type = 'button';
  x.className = 'hz-x';
  x.setAttribute('aria-label', 'Close picture');
  x.textContent = '✕';
  const hint = doc.createElement('p');
  hint.className = 'hz-hint';
  hint.setAttribute('role', 'status');
  const HOW = 'Pinch or double-tap to zoom · drag to look around';
  hint.textContent = HOW;
  el.append(img, x, hint);
  doc.body.appendChild(el);
  const overflow = doc.documentElement.style.overflow;
  doc.documentElement.style.overflow = 'hidden';

  // the picture's size at scale 1 (fitted to the view), and the current scale and pan
  let base = { w: 1, h: 1 };
  let st = { s: 1, x: 0, y: 0 };
  const view = () => ({ w: el.clientWidth || win.innerWidth, h: el.clientHeight || win.innerHeight });
  function apply() {
    const v = view();
    st = { s: st.s, ...clampPan(st, base.w * st.s, base.h * st.s, v.w, v.h) };
    img.style.transform = `translate(${st.x}px, ${st.y}px) scale(${st.s})`;
  }
  function fit() {
    const v = view();
    const nw = img.naturalWidth || v.w;
    const nh = img.naturalHeight || v.h;
    // as large as fits (a small picture is enlarged to fit too)
    const k = Math.min(v.w / nw, v.h / nh);
    base = { w: nw * k, h: nh * k };
    img.style.width = `${base.w}px`;
    img.style.height = `${base.h}px`;
    st = { s: 1, x: 0, y: 0 };
    apply();
  }
  const zoomTo = (to, px, py) => {
    st = zoomAround(st, Math.min(MAX_SCALE, Math.max(1, to)), px, py);
    apply();
  };
  if (img.complete && img.naturalWidth) fit();
  img.addEventListener('load', fit); // each picture shown (see show())
  fit();

  // pointers: one drags (when zoomed in), two pinch; a quick second tap zooms in (or back out)
  const pts = new Map();
  let pinch = null;
  let drag = null;
  let lastTap = { t: 0, x: 0, y: 0 };
  const mid = () => {
    const [a, b] = [...pts.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
  };
  const local = (e) => {
    const r = el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  function down(e) {
    if (e.target === x) return;
    el.setPointerCapture?.(e.pointerId);
    pts.set(e.pointerId, local(e));
    if (pts.size === 2) {
      const m = mid();
      pinch = { m, s: st.s, px: (m.x - st.x) / st.s, py: (m.y - st.y) / st.s };
      drag = null;
    } else if (pts.size === 1) {
      const p = pts.get(e.pointerId);
      drag = { x: p.x, y: p.y, sx: st.x, sy: st.y, moved: false };
    }
  }
  function move(e) {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, local(e));
    if (pinch && pts.size >= 2) {
      const m = mid();
      const s = Math.min(MAX_SCALE, Math.max(1, (pinch.s * m.d) / pinch.m.d));
      // the picture's point that was under the fingers stays under them
      st = { s, x: m.x - pinch.px * s, y: m.y - pinch.py * s };
      apply();
    } else if (drag) {
      const p = pts.get(e.pointerId);
      const dx = p.x - drag.x;
      const dy = p.y - drag.y;
      if (Math.abs(dx) > 8 || Math.abs(dy) > 8) drag.moved = true;
      if (st.s > 1) {
        st = { s: st.s, x: drag.sx + dx, y: drag.sy + dy };
        apply();
      }
    }
  }
  function up(e) {
    if (!pts.has(e.pointerId)) return;
    const p = pts.get(e.pointerId);
    pts.delete(e.pointerId);
    if (pinch) {
      if (pts.size < 2) pinch = null;
      drag = null;
      return;
    }
    const d = drag;
    drag = null;
    if (!d || d.moved || e.type === 'pointercancel') return;
    const now = Date.now();
    if (now - lastTap.t < 350 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 40) {
      if (st.s > 1.05) fit();
      else zoomTo(TAP_SCALE, p.x, p.y);
      lastTap = { t: 0, x: 0, y: 0 };
    } else lastTap = { t: now, x: p.x, y: p.y };
  }
  function wheel(e) {
    e.preventDefault();
    const p = local(e);
    zoomTo(st.s * (e.deltaY < 0 ? 1.2 : 1 / 1.2), p.x, p.y);
  }
  function key(e) {
    if (e.key === 'Tab') {
      // the ✕ is all there is to reach: the page behind stays behind
      e.preventDefault();
      x.focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === '+' || e.key === '=') zoomTo(st.s * 1.5, view().w / 2, view().h / 2);
    else if (e.key === '-') zoomTo(st.s / 1.5, view().w / 2, view().h / 2);
  }
  const resize = () => fit();
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', wheel, { passive: false });
  el.addEventListener('dblclick', (e) => e.preventDefault());
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  x.addEventListener('click', () => close());
  doc.addEventListener('keydown', key, true);
  win.addEventListener('resize', resize);

  // the website: Back closes the picture, not the page
  let pushed = false;
  const onPop = () => {
    pushed = false;
    close();
  };
  if (history) {
    win.history.pushState({ ...(win.history.state ?? {}), hzOpen: true }, '');
    pushed = true;
    win.addEventListener('popstate', onPop);
  }

  let open = true;
  function close() {
    if (!open) return;
    open = false;
    doc.removeEventListener('keydown', key, true);
    win.removeEventListener('resize', resize);
    win.removeEventListener('popstate', onPop);
    el.remove();
    doc.documentElement.style.overflow = overflow;
    if (pushed) win.history.back();
    if (before && typeof before.focus === 'function') before.focus();
    onClose?.();
  }
  /** Another picture in its place, fitted to the view: a sharper one that took longer to come. */
  const show = (to) => {
    img.src = to;
  };
  /** Say something at the bottom (still loading, can't be opened); '' puts the hint on zooming back. */
  const say = (words) => {
    hint.textContent = words || HOW;
  };
  x.focus();
  return { el, close, show, say, state: () => ({ ...st }), isOpen: () => open };
}

/** Pictures worth zooming: not ones inside a link (the link wins), nor tiny icons. */
const zoomable = (img) => img instanceof HTMLImageElement && !img.closest('a') && !img.closest('.hz-viewer');

/** Mark the pictures under `root` as zoomable: a zoom-in cursor, and Enter or Space opens one from the keyboard. */
export function markZoomable(root) {
  addStyle(document);
  for (const img of root.querySelectorAll('img')) {
    if (!zoomable(img) || img.classList.contains('hz-zoomable')) continue;
    img.classList.add('hz-zoomable');
    img.tabIndex = 0;
    img.setAttribute('role', 'button');
    img.setAttribute('aria-label', `${img.alt ? `${img.alt}: ` : ''}open full screen to zoom`);
  }
}

/**
 * Tap (or Enter on) any picture under `root` to open it full screen; pictures added later work too. Options as for
 * openImageZoom, plus `onOpen(viewer)`. Returns a function that stops it.
 */
export function enableImageZoom(root, opts = {}) {
  markZoomable(root);
  const openFrom = (img) => {
    const v = openImageZoom(img.currentSrc || img.src, img.alt, opts);
    opts.onOpen?.(v);
    return v;
  };
  const click = (e) => {
    const img = e.target;
    if (!zoomable(img)) return;
    e.preventDefault();
    e.stopPropagation();
    openFrom(img);
  };
  const keydown = (e) => {
    const img = e.target;
    if ((e.key === 'Enter' || e.key === ' ') && zoomable(img)) {
      e.preventDefault();
      openFrom(img);
    }
  };
  root.addEventListener('click', click);
  root.addEventListener('keydown', keydown);
  return () => {
    root.removeEventListener('click', click);
    root.removeEventListener('keydown', keydown);
  };
}
