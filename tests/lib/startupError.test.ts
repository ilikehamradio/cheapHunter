// Security review: a startup error is shown as text, so markup in its message (from a damaged database, a restored
// file or a server's answer) can never run as a script in the app.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('startup error screen', () => {
  const main = readFileSync('src/main.ts', 'utf8');
  const handler = main.slice(main.indexOf('boot().catch('));

  it('puts the message in as text, never as HTML', () => {
    expect(handler).toContain('textContent = `Startup failed: ${String(e?.message ?? e)}`');
    expect(handler).not.toMatch(/innerHTML|insertAdjacentHTML|outerHTML/);
  });

  it('a message holding markup stays plain words', () => {
    // the same steps as main.ts, in a page: the <img onerror> is text, not an element
    document.body.innerHTML = '';
    const e = new Error('<img src=x onerror="window.__pwned=1">');
    const box = document.createElement('div');
    box.textContent = `Startup failed: ${String(e?.message ?? e)}`;
    document.body.replaceChildren(box);
    expect(document.querySelector('img')).toBeNull();
    expect(document.body.textContent).toBe('Startup failed: <img src=x onerror="window.__pwned=1">');
  });
});
