import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { installFocusRing } from '../../src/lib/focusRing';

it('no outline after a tap, and it is back for the keyboard', () => {
  installFocusRing(document);
  const on = () => 'pointer' in document.documentElement.dataset;
  const key = (k: string) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k }));
  expect(on()).toBe(false);
  document.dispatchEvent(new Event('pointerdown'));
  expect(on()).toBe(true);
  key('a');
  key('Unidentified'); // a phone's own keyboard
  expect(on()).toBe(true);
  key('Tab');
  expect(on()).toBe(false);
});

it('both apps use it, and the theme hides the outline of a tapped button or list', () => {
  for (const f of ['src/main.ts', 'src/server/main.ts']) expect(readFileSync(f, 'utf8')).toContain('installFocusRing();');
  expect(readFileSync('src/theme/app.css', 'utf8')).toMatch(/html\[data-pointer\] :has\(> select:focus-visible\) \{\s*outline: none !important;/);
});
