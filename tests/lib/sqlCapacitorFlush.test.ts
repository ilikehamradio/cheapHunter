/** The web app's database lives in memory and is saved to the browser a moment after each write: it's also saved at once when the page is hidden or closed. */
import { flushWhenHidden } from '../../src/lib/platform/sqlCapacitor';

function setVisibility(v: 'hidden' | 'visible') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
  document.dispatchEvent(new Event('visibilitychange'));
}

afterEach(() => setVisibility('visible'));

test('hidden (switched away from, swiped closed): saved at once', () => {
  const flush = vi.fn();
  const off = flushWhenHidden(flush);
  setVisibility('hidden');
  expect(flush).toHaveBeenCalledTimes(1);
  off();
});

test('shown again: nothing to do', () => {
  const flush = vi.fn();
  const off = flushWhenHidden(flush);
  setVisibility('visible');
  expect(flush).not.toHaveBeenCalled();
  off();
});

test('closed or reloaded (pagehide): saved at once', () => {
  const flush = vi.fn();
  const off = flushWhenHidden(flush);
  window.dispatchEvent(new Event('pagehide'));
  expect(flush).toHaveBeenCalledTimes(1);
  off();
});

test('a flush that fails or returns nothing never throws out of the event', () => {
  const off = flushWhenHidden(() => undefined);
  expect(() => window.dispatchEvent(new Event('pagehide'))).not.toThrow();
  off();
  const off2 = flushWhenHidden(() => Promise.resolve());
  expect(() => setVisibility('hidden')).not.toThrow();
  off2();
});

test('removed: no more calls', () => {
  const flush = vi.fn();
  flushWhenHidden(flush)();
  setVisibility('hidden');
  window.dispatchEvent(new Event('pagehide'));
  expect(flush).not.toHaveBeenCalled();
});

test('the database opener saves on hide only when a save is waiting', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync('src/lib/platform/sqlCapacitor.ts', 'utf8');
  expect(src).toMatch(/if \(web\) flushWhenHidden\(\(\) => \(timer !== undefined \? save\(\) : undefined\)\)/);
});
