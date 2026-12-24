/**
 * A long-press opens a new screen while the finger is still down. When it lifts, the browser sends a click to
 * whatever is now under it (on the new spot screen, a button such as "Start navigation"). After a long-press,
 * swallowGhostTap() drops clicks until shortly after the finger lifts, so that lift can't press anything.
 */
export const GHOST_AFTER_LIFT_MS = 400;
export const GHOST_MAX_MS = 5000;

export function swallowGhostTap(doc: Document = document): () => void {
  const stop = (ev: Event) => {
    ev.stopPropagation();
    ev.preventDefault();
  };
  let done = false;
  let afterLift: ReturnType<typeof setTimeout> | undefined;
  const off = () => {
    if (done) return;
    done = true;
    clearTimeout(afterLift);
    clearTimeout(cap);
    doc.removeEventListener('click', stop, true);
    doc.removeEventListener('touchend', lift, true);
  };
  const lift = () => {
    doc.removeEventListener('touchend', lift, true);
    afterLift = setTimeout(off, GHOST_AFTER_LIFT_MS);
  };
  doc.addEventListener('click', stop, true);
  doc.addEventListener('touchend', lift, true);
  const cap = setTimeout(off, GHOST_MAX_MS);
  return off;
}
