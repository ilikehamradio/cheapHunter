/**
 * The best-sit card (Forecast > Best sits; reused by the unified UI): the % (or range, or the no-% reason) is always
 * in the right column, never on its own line; bad or missing numbers never show a wrong number.
 */
import { mount } from '@vue/test-utils';
import BestSitCard from '../../src/components/BestSitCard.vue';

const base = { rank: 1, day: 'Thu, Dec 31', time: '7–9 AM', see: 'See Thursday morning ›', pct: 42 as number | null };
const card = (props: Record<string, unknown> = {}) => mount(BestSitCard, { props: { ...base, ...props } });

test('the % is the last part of the card (its right column), the text column holds the rest', () => {
  const w = card({ odds: '3 times better than usual', weather: '42°F · clear', where: 'West Fork' });
  const btn = w.get('button[data-test="win"]');
  expect(btn.element.lastElementChild!.getAttribute('data-test')).toBe('win-chance');
  expect(w.get('[data-test="win-p"]').text()).toBe('42%');
  expect(w.get('.win-when').text()).toBe('Thu, Dec 31 · 7–9 AM');
  const body = w.get('.win-body');
  for (const t of ['win-odds', 'win-wx', 'win-see']) expect(body.find(`[data-test="${t}"]`).exists()).toBe(true);
  expect(body.text()).not.toMatch(/%/);
  expect(w.get('.win-where').text()).toBe('West Fork');
});

test('a range shows "about 15–43%" in the right column; a bad or missing range falls back to the %', () => {
  expect(card({ pctLow: 15, pctHigh: 43 }).get('[data-test="win-p"]').text()).toBe('about15–43%');
  expect(card({ pctLow: 15, pctHigh: 43 }).get('.win-range .about').text()).toBe('about');
  for (const [lo, hi] of [[null, 43], [15, null], [43, 15], [20, 20], [undefined, undefined]])
    expect(card({ pctLow: lo, pctHigh: hi }).get('[data-test="win-p"]').text()).toBe('42%');
  // no % (not reliable yet): never a range, even if one is sent
  const w = card({ pct: null, pctLow: 15, pctHigh: 43, reason: 'Not reliable yet' });
  expect(w.find('[data-test="win-p"]').exists()).toBe(false);
  expect(w.get('[data-test="win-nodata"]').text()).toBe('Not reliable yet');
  expect(w.text()).not.toMatch(/\d%/);
});

test('no %: the reason in the right column, "More weeks needed" when none is given; no "chance of a visit" words', () => {
  const w = card({ pct: null, reason: undefined });
  expect(w.get('[data-test="win-nodata"]').text()).toBe('More weeks needed');
  expect(w.find('[data-test="win-odds"]').exists()).toBe(false);
  expect(w.get('.sr-only').text()).toBe('for a percentage');
  expect(card({ pct: null, reason: 'Checking…' }).get('[data-test="win-nodata"]').text()).toBe('Checking…');
});

test('missing words leave no empty rows; a tap anywhere on the card selects it', async () => {
  const w = card({ odds: '', weather: null, where: '' });
  expect(w.find('.win-where').exists()).toBe(false);
  expect(w.find('[data-test="win-wx"]').exists()).toBe(false);
  expect(w.get('[data-test="win-odds"]').text()).toBe('chance of a visit');
  await w.get('.win-chance').trigger('click');
  expect(w.emitted('select')).toHaveLength(1);
});

test('B look (chevron): a › at the far right, "See … ›" kept for screen readers only', () => {
  const w = card({ chevron: true });
  const btn = w.get('button[data-test="win"]').element;
  expect(btn.lastElementChild!.className).toBe('win-go');
  expect(btn.lastElementChild!.getAttribute('aria-hidden')).toBe('true');
  expect(w.get('[data-test="win-see"]').classes()).toContain('sr-only');
  expect(card().find('.win-go').exists()).toBe(false);
});
