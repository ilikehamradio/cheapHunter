/** The "Moon and weather" card: the server's counts in words, never a claim the counts don't support. */
import { mount } from '@vue/test-utils';
import MoonWeather from '../../src/components/MoonWeather.vue';
import { conditionsOf } from '../../src/lib/moonWeather';

const level = (value: string, ratio: number, o = {}) => ({ value, hits: 30, hours: 180, ratio, clear: false, daylight_hits: 12, ...o });
const raw = (...factors: unknown[]) => ({ from: '2026-09-18', through: '2026-12-16', hours: 2000, moon_cycles: 4, factors });
const moon = { factor: 'moonpos', levels: [level('Overhead', 1.34), level('Underfoot', 0.71), level('In between', 1.02)] };

test('each way against usual: words, counts and a bar from the middle; daylight only for the phase', () => {
  const c = conditionsOf(raw(moon, { factor: 'moon', levels: [level('New', 1), level('Full', 1.2)] }), 'Any deer')!;
  expect(c.groups.map((g) => g.title)).toEqual(['Where the moon is', 'Moon phase']);
  expect(c.groups[0].rows.map((r) => [r.label, r.change, r.count, r.daylight])).toEqual([
    ['Overhead', '+30%', '30 of 180 hours', null], ['Underfoot', '\u221230%', '30 of 180 hours', null], ['Other hours', 'usual', '30 of 180 hours', null]]);
  expect([c.groups[0].rows[0].left, c.groups[0].rows[1].left + c.groups[0].rows[1].width]).toEqual([50, 50]);
  expect(c.groups[1].rows[0].daylight).toBe('40% of visits in daylight');
  expect(c.lead).toMatch(/^Nothing stands out clearly yet/);
  expect(c.since).toBe('Your photos from Sep 18 to Dec 16.');
});

test('the sentence on top names only what the server calls clear', () => {
  const f = [{ factor: 'moonpos', levels: [level('Overhead', 1.5, { clear: true }), level('Underfoot', 2)] }, { factor: 'wind', levels: [level('Under 5 mph', 1.1), level('Over 10 mph', 0.5, { clear: true })] }];
  expect(conditionsOf(raw(...f), 'Any deer')!.lead).toBe('Deer came clearly more often with the moon overhead, and less often with wind over 10 mph.');
  expect(conditionsOf(raw(...f), 'Buck')!.lead).toMatch(/^A buck came clearly/);
  const w = mount(MoonWeather, { props: { data: conditionsOf(raw(...f), 'Any deer')! } });
  expect(w.findAll('[data-test="mw-row"].clear')).toHaveLength(2);
  expect(w.text()).toContain('Bold: more than luck explains');
});

test('junk, an older server or too little to compare: no card', () => {
  for (const x of [undefined, null, 'x', {}, raw(), raw(null, { factor: 'moonpos' }, { factor: 'constructor', levels: moon.levels }), raw({ factor: 'moonpos', levels: [level('Overhead', 1)] }),
    raw({ factor: 'moonpos', levels: [level('Overhead', NaN), level('Underfoot', 1, { hits: 200 }), level('In between', 1)] })]) expect(conditionsOf(x)).toBeNull();
});
