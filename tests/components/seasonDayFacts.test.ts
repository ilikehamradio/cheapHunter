// The opened day's facts (SeasonDayFacts) and the camera checklist (CameraMix), with good, sparse and junk data.
import { mount } from '@vue/test-utils';
import CameraMix from '../../src/components/CameraMix.vue';
import SeasonDayFacts from '../../src/components/SeasonDayFacts.vue';
import { normalizeSeason } from '../../src/lib/serverPhotos';

const D = '2026-11-14';
const season = (over: Record<string, unknown> = {}) => normalizeSeason({ days: { [D]: [23, 58, 31, 11, 0.2, 13, '07:15', '17:12', 'Waning gibbous'] }, people: [`${D}T14:38:00`], ...over });
const show = (s: ReturnType<typeof season>, starts: string[] = []) => mount(SeasonDayFacts, { props: { day: D, season: s, starts } });

test('camera hours, weather, sun, moon, people, and each hour’s visits with the light under them', () => {
  const w = show(season({ feeder: { enabled: true, times: ['17:00', 'junk'], since: '2026-11-01' } }), [`${D}T06:40:00`, `${D}T06:55:00`, `${D}T17:10:00`]);
  expect(w.find('[data-test=day-ran]').text()).toBe('Camera likely on 23 of 24 hours · 31–58°F · clear · wind to 11 mph · rain 0.2″');
  expect(w.find('[data-test=day-credit]').text()).toContain('Open-Meteo.com'); // wherever its weather is shown
  expect(w.find('[data-test=day-sun]').text()).toBe('Sunrise 7:15 AM, sunset 5:12 PM · waning gibbous moon');
  expect(w.find('[data-test=day-people]').text()).toBe('Someone was at a camera: 2:38 PM');
  const cells = w.findAll('.cells i');
  expect(cells).toHaveLength(24);
  expect(cells.map((c) => c.text()).filter(Boolean)).toEqual(['2', '1']);
  expect(cells[17].attributes('title')).toBe('5 PM: 1 visit, feeder drop');
  expect(w.text()).toContain('shooting light (approx.)');
});

test('no feeder before the day it started; no hours strip on a day without visits', () => {
  const s = season({ feeder: { enabled: true, times: ['17:00'], since: '2026-11-20' } });
  expect(show(s, [`${D}T06:40:00`]).text()).not.toContain('feeder');
  expect(show(s).find('[data-test=day-hours]').exists()).toBe(false);
});

test('missing and junk facts are left out, never NaN; no camera is said so', () => {
  const junk = season({ days: { [D]: [0, 'hot', NaN, -4, null, 900, '25:99', 7, '<b>'], nonsense: 5 }, people: ['x', null, 7], feeder: 'yes' });
  const w = show(junk, ['garbage', `${D}T09:00:00`]);
  expect(w.find('[data-test=day-ran]').text()).toBe('No photos for 3 days or more around this day');
  expect(w.find('[data-test=day-sun]').exists()).toBe(false);
  expect(w.find('[data-test=day-credit]').exists()).toBe(false);
  expect(w.find('[data-test=day-people]').exists()).toBe(false);
  expect(w.text()).not.toMatch(/NaN|undefined|null|<b>/);
  const none = show(normalizeSeason({}));
  expect(none.text()).toBe('');
  expect(show(season({ days: { [D]: [24, 20, null] } })).find('[data-test=day-ran]').text()).toBe('Camera likely on all day · 20°F');
});

test('the camera checklist: a property checks its cameras, nothing checked is refused, Show sends the choice', async () => {
  const cameras = [{ camera: 'a', name: 'Water', property_id: 1 }, { camera: 'b', name: 'Ridge', property_id: 1 }, { camera: 'c', name: 'Ridge', property_id: 2 }];
  const w = mount(CameraMix, { props: { cameras, properties: [{ property_id: 1, name: 'West' }, { property_id: 2, name: 'East' }, { property_id: 3, name: 'Empty' }], selection: { cameras: ['a'] } } });
  const on = () => w.findAll('.cams input').map((i) => (i.element as HTMLInputElement).checked);
  expect(on()).toEqual([true, false, false]);
  expect(w.text()).not.toContain('Empty');
  expect(w.text()).toContain('Ridge (b)');
  await w.find('[data-test=mix-c-a]').setValue(false);
  await w.trigger('submit');
  expect(w.find('[data-test=mix-problem]').text()).toBe('Check at least one camera.');
  await w.find('[data-test=mix-p-2]').setValue(true);
  await w.find('[data-test=mix-c-a]').setValue(true);
  expect(w.find('[data-test=mix-problem]').exists()).toBe(false);
  await w.trigger('submit');
  expect(w.emitted('pick')!.at(-1)).toEqual([{ mix: { properties: [2], cameras: ['a'] } }]);
});
