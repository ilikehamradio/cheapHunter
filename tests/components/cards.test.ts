import { flushPromises, mount } from '@vue/test-utils';
import type { FeatureRow } from '../../src/lib/db';

// ---- boundaries ----
const push = vi.fn();
vi.mock('@ionic/vue', () => ({ useIonRouter: () => ({ push }) }));
vi.mock('../../src/lib/platform/share', () => ({ copyText: vi.fn(async () => {}), openUrl: vi.fn() }));
const rows: { atPoint: FeatureRow[]; byKey: Record<string, FeatureRow> } = vi.hoisted(() => ({ atPoint: [], byKey: {} }));
vi.mock('../../src/lib/db', () => ({
  featuresAtPoint: vi.fn(async () => rows.atPoint),
  getFeature: vi.fn(async (k: string) => rows.byKey[k] ?? null),
}));
const addWaypoint = vi.hoisted(() => vi.fn(async () => 'wp1'));
vi.mock('../../src/lib/markups', () => ({ addWaypoint }));

import OwnerLookupSection from '../../src/components/OwnerLookupSection.vue';
import ParcelCard from '../../src/components/ParcelCard.vue';
import SearchPinCard from '../../src/components/SearchPinCard.vue';
import { mapBus } from '../../src/lib/mapBus';
import { BUILTIN_SOURCES } from '../../src/lib/sources';

const row = (over: Partial<FeatureRow>): FeatureRow => ({
  key: 'tn:1', kind: 'parcel', source_id: 'tn', owner: 'KIRBY JAMES T & LILLIAN L & TOMMY KIRBY', owner2: null, mail: null,
  site: 'REX LN', acres: 18.92, parcel_no: '093 057 03001', county: 'White', value: null, legal: null, cls: 'private', access: null,
  unit_name: null, attrs: JSON.stringify({ LINK_TPAD: 'https://assessment.cot.tn.gov/TPAD/Parcel/GIS?gislink=093057' }),
  geom: '{}', minx: 0, miny: 0, maxx: 0, maxy: 0, updated: 0, ...over,
});
const button = (w: ReturnType<typeof mount>, text: string) => w.findAll('button').find((b) => b.text().includes(text));

beforeEach(() => {
  push.mockClear();
  rows.atPoint = [];
  rows.byKey = {};
});

describe('<SearchPinCard>', () => {
  const pin = { coord: [-85.36, 35.918] as [number, number], label: '35.91800, -85.36000' };

  test('shows the owner of the parcel under the pin with Find contact', async () => {
    rows.atPoint = [row({})];
    const w = mount(SearchPinCard, { props: { pin } });
    expect(w.text()).toContain('Dropped pin');
    await flushPromises();
    expect(w.text()).toContain('KIRBY JAMES T & LILLIAN L & TOMMY KIRBY');
    expect(w.text()).toMatch(/Private land · 18\.9 ac/i);
    expect(w.emitted('land')!.at(-1)).toEqual(['tn:1']);
    await button(w, 'Find contact')!.trigger('click');
    expect(push).toHaveBeenCalledWith('/parcel/tn%3A1?focus=contact');
  });

  test('says when nothing is stored there yet', async () => {
    const w = mount(SearchPinCard, { props: { pin } });
    await flushPromises();
    expect(w.text()).toContain('No land record here yet');
    expect(button(w, 'Find contact')).toBeUndefined();
  });

  test('re-checks when land data arrives later (dataVersion bump)', async () => {
    const w = mount(SearchPinCard, { props: { pin } });
    await flushPromises();
    expect(w.text()).toContain('No land record here yet');
    rows.atPoint = [row({ owner: 'HARDIE PAMELA ANN' })];
    mapBus.bumpData();
    await flushPromises();
    expect(w.text()).toContain('HARDIE PAMELA ANN');
  });

  test('public land shows the agency and access, without Find contact', async () => {
    rows.atPoint = [row({ kind: 'public', cls: 'state', owner: 'Tennessee Wildlife Resources Agency', unit_name: 'Catoosa WMA', access: 'OA', acres: 77699 })];
    const w = mount(SearchPinCard, { props: { pin } });
    await flushPromises();
    expect(w.text()).toContain('Catoosa WMA');
    expect(w.text()).toContain('Open Access');
    expect(button(w, 'Find contact')).toBeUndefined();
  });

  test('a named search result keeps its label; close clears', async () => {
    const w = mount(SearchPinCard, { props: { pin: { ...pin, label: 'Sparta' } } });
    expect(w.text()).toContain('Sparta');
    await w.find('[aria-label="Remove pin"]').trigger('click');
    expect(w.emitted('close')).toBeTruthy();
  });

  test('Save waypoint opens an unsaved waypoint at the pin (saved only from the editor)', async () => {
    const w = mount(SearchPinCard, { props: { pin } });
    await flushPromises();
    await button(w, 'Save waypoint')!.trigger('click');
    await flushPromises();
    expect(push).toHaveBeenCalledWith({ path: '/waypoint/new', query: { lon: '-85.3600000', lat: '35.9180000' } });
    expect(addWaypoint).not.toHaveBeenCalled();
  });

  test('a named search result keeps its name for the new waypoint', async () => {
    const w = mount(SearchPinCard, { props: { pin: { ...pin, label: 'Sparta' } } });
    await flushPromises();
    await button(w, 'Save waypoint')!.trigger('click');
    expect(push).toHaveBeenCalledWith({ path: '/waypoint/new', query: { lon: '-85.3600000', lat: '35.9180000', name: 'Sparta' } });
  });
});

describe('<ParcelCard>', () => {
  test('private parcel: owner, mailing address, Details + Find contact', async () => {
    rows.byKey['nc:42'] = row({ key: 'nc:42', source_id: 'nc', owner: 'UPCHURCH, SHERRY B', mail: '6012 CLINT CAVINESS RD, RAMSEUR, NC, 27316', acres: 68.3 });
    const w = mount(ParcelCard, { props: { featureKey: 'nc:42' } });
    await flushPromises();
    expect(w.text()).toContain('UPCHURCH, SHERRY B');
    expect(w.text()).toMatch(/Mail: 6012 CLINT CAVINESS RD/);
    expect(button(w, 'Copy address')).toBeDefined();
    await button(w, 'Find contact')!.trigger('click');
    expect(push).toHaveBeenCalledWith('/parcel/nc%3A42?focus=contact');
  });

  test('public land: unit name and access; no contact actions', async () => {
    rows.byKey['padus:1'] = row({ key: 'padus:1', kind: 'public', cls: 'usfs', owner: 'U.S. Forest Service', unit_name: 'Cherokee National Forest', access: 'OA' });
    const w = mount(ParcelCard, { props: { featureKey: 'padus:1' } });
    await flushPromises();
    expect(w.text()).toContain('Cherokee National Forest');
    expect(w.text()).toMatch(/U\.S\. Forest Service · Open Access/);
    expect(button(w, 'Find contact')).toBeUndefined();
  });
});

describe('<OwnerLookupSection>', () => {
  const tn = BUILTIN_SOURCES.find((s) => s.id === 'tn')!;
  const nc = BUILTIN_SOURCES.find((s) => s.id === 'nc')!;

  test('Tennessee: official TPAD record first, then each owner', () => {
    const w = mount(OwnerLookupSection, { props: { f: row({}), src: tn } });
    expect(w.text()).toContain('Owners: James T Kirby · Lillian L Kirby · Tommy Kirby');
    expect(w.findAll('.group').map((g) => g.text())).toEqual(['Official record', 'James T Kirby', 'Lillian L Kirby', 'Tommy Kirby', 'County records']);
    expect(w.text()).toContain('State tax record (TPAD)');
  });

  test('NC: mailing city shown; no official-record group', () => {
    const w = mount(OwnerLookupSection, {
      props: { f: row({ source_id: 'nc', owner: 'UPCHURCH, SHERRY B', mail: '6012 CLINT CAVINESS RD, RAMSEUR, NC, 27316', attrs: '{}' }), src: nc },
    });
    expect(w.text()).toMatch(/Mailing: Ramseur, NC 27316/);
    expect(w.text()).not.toContain('Official record');
    expect(w.findAll('.ll').filter((n) => n.text() === 'TruePeopleSearch')).toHaveLength(1);
  });

  test('business owner gets registry lookups', () => {
    const w = mount(OwnerLookupSection, { props: { f: row({ owner: 'AVIAGEN INC', attrs: '{}' }), src: tn } });
    expect(w.text()).toMatch(/business or trust/);
    expect(w.text()).toContain('Business registration');
    expect(w.text()).not.toContain('TruePeopleSearch');
  });

  test('renders nothing when there is no owner', () => {
    expect(mount(OwnerLookupSection, { props: { f: row({ owner: null }), src: tn } }).text()).toBe('');
  });

  test('only https record links are used', () => {
    const w = mount(OwnerLookupSection, { props: { f: row({ attrs: JSON.stringify({ LINK_TPAD: 'javascript:alert(1)' }) }), src: tn } });
    expect(w.text()).not.toContain('State tax record (TPAD)');
  });
});
