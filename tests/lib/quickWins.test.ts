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

describe('Measure bar', () => {
  const map = src('src/views/MapPage.vue');
  it('has a Line / Area switch showing both choices, not a toggle that names the current mode', () => {
    expect(map).toMatch(/data-test="measure-line"[^>]*:aria-checked="!measurePoly"/);
    expect(map).toMatch(/data-test="measure-area"[^>]*:aria-checked="measurePoly"/);
    expect(map).not.toMatch(/measurePoly \? 'Area' : 'Distance'/);
  });
  it('asks to name a line as a line', () => {
    expect(map).toContain(":placeholder=\"measurePoly ? 'Name this area' : 'Name this line'\"");
  });
});

describe('Search screen', () => {
  it('says what you can type before you type anything', () => {
    const page = src('src/views/SearchPage.vue');
    expect(page).toMatch(/v-if="!q\.trim\(\)"[^>]*data-test="search-hint"/);
    expect(page).toContain('a parcel ID, one of your spots, or coordinates');
  });
});
