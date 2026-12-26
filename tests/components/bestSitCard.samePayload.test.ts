/**
 * The same made-up payloads as the forecast server's tests (tests/fixtures/sit-card-cases.json, kept identical in both
 * repos): the phone card's right column must read the same lines as the web card's for each one.
 */
import { mount } from '@vue/test-utils';
import cases0 from '../fixtures/sit-card-cases.json';
import BestSitCard from '../../src/components/BestSitCard.vue';
import { noPctLabel, recordPeriod, windowPct, windowReason } from '../../src/lib/forecastServer';

const { cases } = cases0 as { cases: any[] };

test.each(cases.map((c: any) => [c.name, c]))('%s', (_name, c: any) => {
  const { m, w } = c;
  const r = windowReason(w);
  const w2 = mount(BestSitCard, {
    props: {
      rank: 1, day: 'Thu, Dec 31', time: '7–9 AM', see: 'See ›', chevron: true,
      // the page's own mapping (ForecastPage: shownPct, sitReason, the record props)
      pct: m.show_pct === false ? null : windowPct(w),
      pctLow: w.pct_low ?? null, pctHigh: w.pct_high ?? null, headline: w.headline ?? null,
      reason: noPctLabel(null, r !== undefined ? { ...m, pct_reason: r } : m),
      recordHits: w.record_hits ?? null, recordSits: w.record_sits ?? null, recordCaption: 'days deer came',
      recordPeriod: recordPeriod(w), seasonHits: w.season_hits ?? null, seasonSits: w.season_sits ?? null,
    },
  });
  const lines = [...w2.get('[data-test="win-chance"]').element.children].filter((e) => !e.classList.contains('sr-only')).map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim());
  expect(lines).toEqual(c.lines);
});
