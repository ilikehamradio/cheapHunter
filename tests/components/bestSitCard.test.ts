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

test('headline "record": a big "4 of 12" with what it counts, and a range small under it only when both ends are sent', () => {
  const w = card({ headline: 'record', pct: null, recordHits: 4, recordSits: 12, recordCaption: 'days deer came', pctLow: 20, pctHigh: 55 });
  const col = w.get('[data-test="win-chance"]');
  expect(col.get('[data-test="win-record"]').text()).toBe('4 of 12');
  expect(col.get('[data-test="win-caption"]').text()).toBe('days deer came');
  expect(col.get('[data-test="win-range"]').text()).toBe('about 20–55%');
  expect(w.find('[data-test="win-p"]').exists()).toBe(false);
  expect(w.find('[data-test="win-nodata"]').exists()).toBe(false);
  // the record wins even when a % is sent; a bad or partial range is never shown
  expect(card({ headline: 'record', pct: 31, recordHits: 4, recordSits: 12 }).find('[data-test="win-p"]').exists()).toBe(false);
  for (const [lo, hi] of [[null, null], [null, 55], [55, 20], [30, 30], [-5, 40], [20, 140], [undefined, undefined]])
    expect(card({ headline: 'record', pct: null, recordHits: 4, recordSits: 12, pctLow: lo, pctHigh: hi }).find('[data-test="win-range"]').exists()).toBe(false);
});

test('headline "pct": the % big, "seen 4 of 12 past days" small under it (M2: labeled, not the working behind the %); never a range', () => {
  const w = card({ headline: 'pct', pct: 31, recordHits: 4, recordSits: 12, pctLow: 20, pctHigh: 55 });
  expect(w.get('[data-test="win-p"]').text()).toBe('31%');
  expect(w.get('[data-test="win-record-line"]').text()).toBe('seen 4 of 12 past days');
  // two short lines at most, broken only between the phrases (never spilling out of the column)
  expect(w.get('[data-test="win-record-line"]').classes()).toContain('win-wrap');
  expect(w.findAll('[data-test="win-record-line"] .nw').map((e) => e.text())).toEqual(['seen 4 of 12', 'past days']);
  expect(card({ headline: 'pct', pct: 99, recordHits: 120, recordSits: 365 }).get('[data-test="win-chance"]').classes()).toContain('wide');
  expect(w.find('[data-test="win-range"]').exists()).toBe(false);
  expect(card({ headline: 'pct' }).find('[data-test="win-record-line"]').exists()).toBe(false);
  // headline "pct" but no % to trust: the record, else the reason
  expect(card({ headline: 'pct', pct: null, recordHits: 4, recordSits: 12 }).get('[data-test="win-record"]').text()).toBe('4 of 12');
  expect(card({ headline: 'pct', pct: null }).get('[data-test="win-nodata"]').text()).toBe('More weeks needed');
});

test('headline "reason": the short reason, even when a % or a record is sent', () => {
  const w = card({ headline: 'reason', pct: 31, recordHits: 4, recordSits: 12, reason: 'Not reliable yet' });
  expect(w.get('[data-test="win-nodata"]').text()).toBe('Not reliable yet');
  expect(w.text()).not.toMatch(/\d%|4 of 12/);
});

test('a bad past record (missing, zero days, more hits than days, negative, fractions, NaN, text) is never shown', () => {
  for (const [h, s] of [[null, 10], [6, null], [0, 0], [11, 10], [-1, 10], [2.5, 10], [NaN, 10], [6, Infinity], ['4', '12'], [undefined, undefined]]) {
    const w = card({ headline: 'record', pct: null, recordHits: h, recordSits: s, reason: 'Not reliable yet' });
    expect(w.find('[data-test="win-record"]').exists()).toBe(false);
    expect(w.get('[data-test="win-nodata"]').text()).toBe('Not reliable yet');
  }
  expect(card({ headline: 'record', pct: null, recordHits: 0, recordSits: 4 }).get('[data-test="win-record"]').text()).toBe('0 of 4');
  // an older server (no headline): its % as before, the record small under it
  expect(card({ pct: 31, recordHits: 4, recordSits: 12 }).get('[data-test="win-p"]').text()).toBe('31%');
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

test('M1/M4: a range with no record leads the right column, big "15–43%" with "rough chance"; never a reason and a number together', () => {
  const w = card({ pct: null, pctLow: 15, pctHigh: 43, reason: 'Not reliable yet' });
  const col = w.get('[data-test="win-chance"]');
  expect(col.get('[data-test="win-range-head"]').text()).toBe('15–43%');
  expect(col.get('[data-test="win-caption"]').text()).toBe('rough chance');
  expect(col.text()).not.toMatch(/Not reliable|More weeks|about/);
  expect(w.get('.win-body').text()).not.toMatch(/%/);
  expect(card({ pct: null, pctLow: 85, pctHigh: 99 }).get('[data-test="win-range-head"]').text()).toBe('85–99%');
  // the server's "reason" headline means no number at all
  const r = card({ headline: 'reason', pct: null, pctLow: 15, pctHigh: 43 });
  expect(r.find('[data-test="win-range-head"]').exists()).toBe(false);
  expect(r.text()).not.toMatch(/\d%/);
});

test('L1/L3: junk ranges are never shown as sent (inverted, outside 1..99, 0–100, equal, NaN, text); fractions are rounded', () => {
  for (const [lo, hi] of [[43, 15], [-5, 150], [0, 100], [0, 40], [20, 100], [20, 20], [20.4, 20.2], [NaN, 40], [10, Infinity], ['15', '43'], [null, 43]]) {
    for (const extra of [{}, { headline: 'record', recordHits: 4, recordSits: 12 }]) {
      const w = card({ pct: null, pctLow: lo, pctHigh: hi, ...extra });
      expect(w.find('[data-test="win-range"]').exists()).toBe(false);
      expect(w.find('[data-test="win-range-head"]').exists()).toBe(false);
      expect(w.text()).not.toMatch(/NaN|undefined|Infinity|-5|150|0–100/);
    }
  }
  expect(card({ pct: null, pctLow: 15.3333, pctHigh: 43.5 }).get('[data-test="win-range-head"]').text()).toBe('15–44%');
});

test('L1: a three-digit record gets the wider column and a step smaller text, on one line', () => {
  const w = card({ headline: 'record', pct: null, recordHits: 100, recordSits: 365 });
  expect(w.get('[data-test="win-chance"]').classes()).toContain('wide');
  expect(w.get('[data-test="win-record"]').classes()).toContain('wide');
  expect(w.get('[data-test="win-record"]').text()).toBe('100 of 365');
  expect(card({ headline: 'record', pct: null, recordHits: 4, recordSits: 12 }).get('[data-test="win-chance"]').classes()).not.toContain('wide');
  for (const [h, s] of [[4, 1e308], [99999, 100000], [4, 10000]])
    expect(card({ headline: 'record', pct: null, recordHits: h, recordSits: s }).find('[data-test="win-record"]').exists()).toBe(false);
});

test('L2/L4 the one rule: headline "record" with a bad record falls to a good %, then the range, then the reason; "reason" always the reason', () => {
  expect(card({ headline: 'record', pct: 40, recordHits: 15, recordSits: 12 }).get('[data-test="win-p"]').text()).toBe('40%');
  expect(card({ headline: 'record', pct: null, recordHits: null, recordSits: null, pctLow: 15, pctHigh: 43 }).get('[data-test="win-range-head"]').text()).toBe('15–43%');
  expect(card({ headline: 'pct', pct: 150, recordHits: 4, recordSits: 12 }).get('[data-test="win-record"]').text()).toBe('4 of 12');
  expect(card({ headline: 'banana', pct: 31 }).get('[data-test="win-p"]').text()).toBe('31%');
  expect(card({ headline: 'reason', pct: 31, recordHits: 4, recordSits: 12, reason: 'Checking…' }).get('[data-test="win-nodata"]').text()).toBe('Checking…');
});

test('M5/F2: a supplied record never leaves "Not reliable yet" as the card headline', () => {
  for (const reason of ['Not reliable yet', 'More weeks needed', 'Checking…'])
    for (const headline of ['record', null, 'pct']) {
      const w = card({ headline, pct: null, recordHits: 10, recordSits: 61, reason, pctLow: 9, pctHigh: 28 });
      expect(w.get('[data-test="win-record"]').text()).toBe('10 of 61');
      expect(w.text()).not.toContain(reason);
    }
});

describe('last 4 weeks (newer servers): the big number is the recent count, the season in small print', () => {
  const rec = { headline: 'record', pct: null, recordHits: 14, recordSits: 28, recordCaption: 'days deer came' };
  test('recent: big "14 of 28", "days deer came", small "36 of 85 this season"; three lines, the range gives way', () => {
    const w = card({ ...rec, recordPeriod: 'recent', seasonHits: 36, seasonSits: 85, pctLow: 20, pctHigh: 55 });
    const col = w.get('[data-test="win-chance"]');
    expect(col.get('[data-test="win-record"]').text()).toBe('14 of 28');
    expect(col.get('[data-test="win-caption"]').text()).toBe('days deer came');
    expect(col.get('[data-test="win-season"]').text()).toBe('36 of 85 this season');
    expect(col.find('[data-test="win-range"]').exists()).toBe(false);
    expect(col.findAll('.win-small, .win-caption, b')).toHaveLength(3);
    expect(col.text()).not.toMatch(/chance|4 weeks/i);
  });
  test('season fallback: the season count big, "this season" in the caption, no second line, never "4 weeks"', () => {
    const w = card({ ...rec, recordHits: 4, recordSits: 12, recordPeriod: 'season', seasonHits: 4, seasonSits: 12 });
    expect(w.get('[data-test="win-record"]').text()).toBe('4 of 12');
    expect(w.get('[data-test="win-caption"]').text()).toBe('days deer came this season');
    expect(w.find('[data-test="win-season"]').exists()).toBe(false);
    expect(w.text()).not.toMatch(/4 weeks/);
  });
  test('a % leads: "seen 14 of 28 past days" small (the recent count), no season line', () => {
    const w = card({ headline: 'pct', pct: 31, recordHits: 14, recordSits: 28, recordPeriod: 'recent', seasonHits: 36, seasonSits: 85 });
    expect(w.get('[data-test="win-record-line"]').text()).toBe('seen 14 of 28 past days');
    expect(w.find('[data-test="win-season"]').exists()).toBe(false);
  });
  test('junk season counts or period: no season line, the range comes back; an older server (no period) as before', () => {
    for (const [h, s] of [[90, 85], [null, 85], [-1, 4], [1.5, 4], ['36', '85'], [4, 1e6]]) {
      const w = card({ ...rec, recordPeriod: 'recent', seasonHits: h, seasonSits: s, pctLow: 20, pctHigh: 55 });
      expect(w.find('[data-test="win-season"]').exists()).toBe(false);
      expect(w.get('[data-test="win-range"]').text()).toBe('about 20–55%');
    }
    for (const p of [null, 'banana', 7]) {
      const w = card({ ...rec, recordPeriod: p, seasonHits: 36, seasonSits: 85 });
      expect(w.get('[data-test="win-caption"]').text()).toBe('days deer came');
      expect(w.find('[data-test="win-season"]').exists()).toBe(false);
    }
  });
  test('a three-digit season count widens the column and wraps only between its two phrases', () => {
    const w = card({ ...rec, recordPeriod: 'recent', seasonHits: 120, seasonSits: 365 });
    expect(w.get('[data-test="win-chance"]').classes()).toContain('wide');
    expect(w.findAll('[data-test="win-season"] .nw').map((e) => e.text())).toEqual(['120 of 365', 'this season']);
  });
});

test('a season no longer than the last 4 weeks (the same days) is not said twice; the range comes back', () => {
  const w = card({ headline: 'record', pct: null, recordHits: 5, recordSits: 7, recordPeriod: 'recent', seasonHits: 5, seasonSits: 7, pctLow: 20, pctHigh: 55 });
  expect(w.find('[data-test="win-season"]').exists()).toBe(false);
  expect(w.get('[data-test="win-range"]').text()).toBe('about 20–55%');
});
