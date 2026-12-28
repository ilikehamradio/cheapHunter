/**
 * The outline around the focused button is for the keyboard only. After a tap or click the focus stays on what was
 * tapped (Android counts a tapped list as :focus-visible), so <html> says data-pointer until a moving key is pressed, and
 * theme/app.css draws no outline then. Text boxes keep theirs.
 */
const MOVES = new Set(['Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

export function installFocusRing(doc: Document = document) {
  const root = doc.documentElement;
  doc.addEventListener('pointerdown', () => (root.dataset.pointer = ''), { capture: true, passive: true });
  doc.addEventListener('keydown', (e) => MOVES.has(e.key) && delete root.dataset.pointer, true);
}
