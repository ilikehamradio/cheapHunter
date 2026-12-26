/**
 * Fresh-eyes review of the best-sit card (qa-r3/review-card): junk from the server that still reaches the screen.
 * All cases are made up; the real server clamps to 1..99 and never sends these.
 */
import { mount } from '@vue/test-utils';
import BestSitCard from '../../src/components/BestSitCard.vue';
import { windowPct } from '../../src/lib/forecastServer';

const base = { rank: 1, day: 'Thu, Dec 31', time: '7–9 AM', see: 'See Thursday morning ›', pct: 42 as number | null };
const card = (props: Record<string, unknown> = {}) => mount(BestSitCard, { props: { ...base, ...props } });

test('R1: a % outside 1..99 or with a fraction is never shown as sent', () => {
  for (const pct of [150, -3, 53.7, 0, NaN, Infinity]) {
    const shown = windowPct({ pct, p: 0.4 } as never);
    expect(shown === null || (Number.isInteger(shown) && shown >= 1 && shown <= 99), `windowPct(${pct}) gave ${shown}`).toBe(true);
    const t = card({ headline: 'pct', pct }).get('[data-test="win-chance"]').text();
    expect(t, `card pct ${pct}`).not.toMatch(/150%|-3%|53\.7%|^0%|NaN|Infinity/);
  }
});

test('R2: headline "record" with a bad record falls through to a good %, not to "More weeks needed"', () => {
  for (const [h, s] of [[15, 12], [null, null], [0, 0]]) {
    const w = card({ headline: 'record', pct: 40, recordHits: h, recordSits: s, reason: 'More weeks needed' });
    expect(w.find('[data-test="win-p"]').exists(), `record ${h} of ${s}`).toBe(true);
    expect(w.text()).not.toContain('More weeks needed');
  }
});

test('R3: a range that says nothing (0–100) and an absurd day count are not shown', () => {
  expect(card({ headline: null, pct: null, pctLow: 0, pctHigh: 100, reason: 'Not reliable yet' }).find('[data-test="win-range"]').exists()).toBe(false);
  expect(card({ headline: 'record', pct: null, recordHits: 4, recordSits: 1e308 }).find('[data-test="win-record"]').exists()).toBe(false);
});
