// The server shell's Location & time screen against a fake server (fetch faked; coordinates and dates made up).
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

vi.mock('@ionic/vue', () => ({ onIonViewWillEnter: (f: () => void) => onMounted(f), onIonViewDidLeave: () => {}, useIonRouter: () => ({ push: vi.fn() }) }));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));

import { locationPatch, normalizeLocation, normalizeZones, zoneGroups } from '../../src/server/admin';
import { sectionRoute } from '../../src/server/nav';
import LocationPage from '../../src/server/views/LocationPage.vue';

const ZONES = ['Africa/Abidjan', 'America/Chicago', 'America/Denver', 'America/New_York', 'UTC'];
const values = (o: object = {}) => ({ lat: 33.3, lon: -108.45, tz: 'America/Denver', camera_clock: 'local', weather_enabled: true, season_opener: '11-15', rut_peak: '', ...o });
let puts: any[] = [];
let answer: (method: string, path: string, body: any) => { status?: number; body?: unknown } | undefined;
let saved: any;

beforeEach(() => {
  puts = [];
  saved = values();
  answer = () => undefined;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET', path = new URL(url).pathname, body = init.body ? JSON.parse(String(init.body)) : undefined;
      if (method === 'PUT') puts.push(body);
      const a = answer(method, path, body) ?? { body: path.endsWith('/timezones') ? ZONES : { values: method === 'PUT' ? (saved = { ...saved, ...body }) : saved } };
      return new Response(JSON.stringify(a.body ?? {}), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

test.each([
  [{ source: 'cameras' }, true],
  [{ source: null }, false],
  [undefined, false],
  ['junk', false],
])('no saved location, and the server uses %j', async (location_used, uses) => {
  answer = (_m, path) => (path.endsWith('/timezones') ? undefined : { body: { values: values({ lat: null, lon: null }), location_used } });
  const w = mount(LocationPage);
  await flushPromises();
  expect(w.find('[data-test=loc-uses]').exists()).toBe(uses);
  expect(w.find('[data-test=loc-missing]').exists()).toBe(!uses);
});

describe('junk from the server', () => {
  test.each([undefined, null, 'x', 4, [], {}, { values: 'x' }, { values: { lat: 'a', lon: 500, tz: '<script>', camera_clock: 'moon', weather_enabled: 'yes', season_opener: '02-30', rut_peak: 'Nov' } }])('%j: nothing set, no crash', (raw) => {
    expect(normalizeLocation(raw)).toEqual({ spot: null, tz: '', cameraClock: 'local', weather: null, seasonOpener: '', rutPeak: '' });
  });
  test('0, 0 and half a location count as none; zones are cleaned and keep the one in use', () => {
    expect(normalizeLocation({ values: { lat: 0, lon: 0 } }).spot).toBeNull();
    expect(normalizeLocation({ values: { lat: 33.3, lon: null } }).spot).toBeNull();
    expect(normalizeZones(['UTC', 7, null, 'UTC', 'bad zone!', 'America/Chicago'], 'Asia/Tokyo')).toEqual(['Asia/Tokyo', 'UTC', 'America/Chicago']);
    expect(normalizeZones('nope')).toEqual([]);
    const g = zoneGroups(ZONES);
    expect(g[0]).toEqual({ label: 'United States', zones: [{ value: 'America/New_York', label: 'Eastern (New York)' }, { value: 'America/Chicago', label: 'Central (Chicago)' }, { value: 'America/Denver', label: 'Mountain (Denver)' }] });
    expect(g[1].zones.map((z) => z.value)).toEqual(['Africa/Abidjan', 'UTC']);
    expect(zoneGroups([])).toEqual([{ label: 'All time zones', zones: [] }]);
  });
  test('only what changed is sent; a date can be cleared, a location never is', () => {
    const was = normalizeLocation({ values: values() });
    expect(locationPatch(was, was)).toEqual({});
    expect(locationPatch(was, { ...was, spot: null, seasonOpener: '', rutPeak: '11-10', weather: false })).toEqual({ season_opener: '', rut_peak: '11-10', weather_enabled: false });
    expect(locationPatch(was, { ...was, spot: { lat: 36.07, lon: -84.87 }, tz: 'America/Chicago' })).toEqual({ lat: 36.07, lon: -84.87, tz: 'America/Chicago' });
  });
  test('links to a section open the new page once it has moved', () => {
    expect(sectionRoute('#settings/location')).toBe('/settings/location');
    expect(sectionRoute('settings/cameras')).toBe('/settings/cameras');
    expect(sectionRoute('#settings/photos')).toBe('/settings/photos');
    expect(sectionRoute('#settings/nothing-here')).toBeNull();
    expect(sectionRoute('#teach')).toBeNull();
    expect(sectionRoute('javascript:alert(1)')).toBeNull();
  });
});

describe('Location & time', () => {
  test('shows what the server has; dates and zones come from lists (nothing typed but the location)', async () => {
    const w = mount(LocationPage);
    await flushPromises();
    expect((w.find('[data-test=loc-spot]').element as HTMLInputElement).value).toBe('33.3, -108.45');
    expect((w.find('[data-test=loc-tz]').element as HTMLSelectElement).selectedOptions[0].text).toBe('Mountain (Denver)');
    expect(w.findAll('input').filter((i) => i.attributes('type') !== 'checkbox')).toHaveLength(1);
    expect((w.find('[data-test=loc-opener] [data-test=md-month]').element as HTMLSelectElement).selectedOptions[0].text).toBe('Nov');
    expect((w.find('[data-test=loc-rut] [data-test=md-month]').element as HTMLSelectElement).selectedOptions[0].text).toBe('Not set');
    expect(w.find('[data-test=loc-rut] [data-test=md-day]').exists()).toBe(false);
    expect(w.text()).toContain('check your state’s regulations');
    expect(w.text()).toContain('Open-Meteo');
  });

  test('one Save sends only the changes; saving again says nothing changed', async () => {
    const w = mount(LocationPage);
    await flushPromises();
    await w.find('[data-test=loc-tz]').setValue('America/Chicago');
    await w.find('[data-test=loc-rut] [data-test=md-month]').setValue('11');
    await w.find('[data-test=loc-rut] [data-test=md-day]').setValue('12');
    await w.find('[data-test=loc-opener] [data-test=md-month]').setValue('0');
    await w.find('[data-test=loc-weather]').trigger('click');
    expect(puts).toEqual([]);
    await w.find('[data-test=loc-form]').trigger('submit');
    await flushPromises();
    expect(puts).toEqual([{ tz: 'America/Chicago', weather_enabled: false, season_opener: '', rut_peak: '11-12' }]);
    expect(w.find('[data-test=loc-note]').text()).toMatch(/^Saved/);
    await w.find('[data-test=loc-form]').trigger('submit');
    await flushPromises();
    expect(puts).toHaveLength(1);
    expect(w.find('[data-test=loc-note]').text()).toMatch(/^Nothing to save/);
  });

  test.each([['', /can’t be taken away/], ['north of town', /two numbers/], ['91, 10', /latitude/], ['0, 0', /ocean/]])('location %j is stopped in plain words, nothing sent', async (v, words) => {
    const w = mount(LocationPage);
    await flushPromises();
    await w.find('[data-test=loc-spot]').setValue(v);
    await w.find('[data-test=loc-form]').trigger('submit');
    await flushPromises();
    expect(w.find('[data-test=loc-problem]').text()).toMatch(words);
    expect(puts).toEqual([]);
  });

  test('a server with no location yet says so by name; other settings still save without one', async () => {
    saved = values({ lat: null, lon: null });
    const w = mount(LocationPage);
    await flushPromises();
    expect(w.find('[data-test=loc-missing]').text()).toMatch(/^No location saved yet/);
    await w.find('[data-test=loc-clock]').setValue('always_std');
    await w.find('[data-test=loc-form]').trigger('submit');
    await flushPromises();
    expect(puts).toEqual([{ camera_clock: 'always_std' }]);
    await w.find('[data-test=loc-spot]').setValue('36.07, -84.87');
    await w.find('[data-test=loc-form]').trigger('submit');
    await flushPromises();
    expect(puts[1]).toEqual({ lat: 36.07, lon: -84.87 });
    expect(w.find('[data-test=loc-missing]').exists()).toBe(false);
  });

  test('the server’s no keeps what was picked and says why; a failed load shows no form', async () => {
    answer = (m) => (m === 'PUT' ? { status: 422, body: { detail: 'tz: not a time zone this server knows, e.g. America/Chicago' } } : undefined);
    const w = mount(LocationPage);
    await flushPromises();
    await w.find('[data-test=loc-tz]').setValue('UTC');
    await w.find('[data-test=loc-form]').trigger('submit');
    await flushPromises();
    expect(w.find('[data-test=loc-problem]').text()).toMatch(/^Not saved\./);
    expect((w.find('[data-test=loc-tz]').element as HTMLSelectElement).value).toBe('UTC');
    answer = () => ({ status: 500, body: {} });
    const w2 = mount(LocationPage);
    await flushPromises();
    expect(w2.find('[data-test=loc-error]').text()).toMatch(/The server had a problem/);
    expect(w2.find('[data-test=loc-form]').exists()).toBe(false);
  });
});
