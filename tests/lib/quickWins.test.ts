// Small plain-words fixes from the usability review, checked in the source so they don't drift back.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const src = (p: string) => readFileSync(p, 'utf8');

describe('Scent cone length chips', () => {
  it('show round yards (~200, ~400, ~900), not 219 / 437 / 875', () => {
    const more = src('src/views/MorePage.vue');
    expect(more).toMatch(/Math\.round\(\(m \* 1\.094\) \/ 100\) \* 100/);
    expect([200, 400, 800].map((m) => Math.round((m * 1.094) / 100) * 100)).toEqual([200, 400, 900]);
  });
});
