/**
 * Keyboard and screen-reader handling for the app's own overlays (the photo viewer, Link to forecast camera, a spot's
 * photo, the map's "Which spot?" chooser). Ionic's alerts and sheets do this themselves; these are plain elements.
 * - On open, the focus moves into the overlay (to `first`, else its first button or field), so a screen reader reads
 *   it and the keyboard starts there.
 * - `trap`: Tab and Shift+Tab go round inside it and never reach the page behind (a modal: the page is covered).
 * - `onEscape`: Esc closes it.
 * - On close, the focus goes back to what had it before (the photo, the button that opened it).
 * - Opened by a tap or click, the focused row shows no ring (data-tapped, theme/app.css) until a key is pressed: the ring
 *   is for the keyboard. The browser alone draws one after a tap on the map, which had no focus to go by.
 * `active` (optional) is for an overlay that's shown with v-if inside a bigger component: it runs while that is true.
 */
import { nextTick, onBeforeUnmount, onMounted, watch, type Ref } from 'vue';

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** The last thing used was a finger or a mouse, not a key. */
let tapped = false;
if (typeof document !== 'undefined') {
  for (const t of ['pointerdown', 'touchstart', 'mousedown']) document.addEventListener(t, () => (tapped = true), { capture: true, passive: true });
  document.addEventListener('keydown', () => (tapped = false), true);
}

/** The overlay's focusable elements, in order, leaving out hidden ones. */
export function focusables(el: HTMLElement): HTMLElement[] {
  return [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => !x.closest('[hidden]') && !x.closest('[inert]'));
}

export interface DialogFocusOptions {
  trap?: boolean;
  onEscape?: () => void;
  first?: () => HTMLElement | null | undefined;
  active?: Ref<unknown>;
}

export function useDialogFocus(el: Ref<HTMLElement | null | undefined>, opts: DialogFocusOptions = {}) {
  let before: HTMLElement | null = null;
  let on = false;

  const onKey = (e: KeyboardEvent) => {
    const box = el.value;
    if (!box) return;
    delete box.dataset.tapped;
    if (e.key === 'Escape' && opts.onEscape) {
      e.preventDefault();
      e.stopPropagation();
      opts.onEscape();
      return;
    }
    if (e.key !== 'Tab' || !opts.trap) return;
    const all = focusables(box);
    if (!all.length) {
      e.preventDefault();
      box.focus();
      return;
    }
    const i = all.indexOf(document.activeElement as HTMLElement);
    if (i < 0 || (e.shiftKey && i === 0) || (!e.shiftKey && i === all.length - 1)) {
      e.preventDefault();
      all[e.shiftKey ? all.length - 1 : 0].focus();
    }
  };
  // a click or a script that puts the focus behind a modal brings it back in
  const onFocusIn = (e: FocusEvent) => {
    const box = el.value;
    if (!opts.trap || !box || box.contains(e.target as Node)) return;
    (focusables(box)[0] ?? box).focus();
  };

  async function open() {
    if (on) return;
    on = true;
    before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('focusin', onFocusIn);
    await nextTick();
    const box = el.value;
    if (!box) return;
    if (tapped) box.dataset.tapped = '';
    const to = opts.first?.() ?? focusables(box)[0];
    if (to) to.focus({ preventScroll: true });
    else {
      if (!box.hasAttribute('tabindex')) box.setAttribute('tabindex', '-1');
      box.focus();
    }
  }
  function close() {
    if (!on) return;
    on = false;
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('focusin', onFocusIn);
    const to = before;
    before = null;
    if (to && to.isConnected) to.focus({ preventScroll: true });
  }

  if (opts.active) {
    watch(opts.active, (v) => (v ? void open() : close()));
    onMounted(() => opts.active!.value && void open());
  } else onMounted(() => void open());
  onBeforeUnmount(close);
}
