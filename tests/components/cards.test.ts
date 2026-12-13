import { flushPromises, mount } from '@vue/test-utils';
import type { FeatureRow } from '../../src/lib/db';

// ---- boundaries ----
const push = vi.fn();
vi.mock('@ionic/vue', () => ({ useIonRouter: () => ({ push }) }));
const openExternal = vi.hoisted(() => vi.fn(async () => true));
vi.mock('../../src/lib/platform/share', () => ({ copyText: vi.fn(async () => {}), openUrl: vi.fn(), openExternal }));
vi.mock('../../src/lib/landData', async () => ({ allSources: async () => (await import('../../src/lib/sources')).BUILTIN_SOURCES }));
const rows: { atPoint: FeatureRow[]; byKey: Record<string, FeatureRow> } = vi.hoisted(() => ({ atPoint: [], byKey: {} }));
vi.mock('../../src/lib/db', () => ({
  featuresAtPoint: vi.fn(async () => rows.atPoint),
  getFeature: vi.fn(async (k: string) => rows.byKey[k] ?? null),
}));
const addWaypoint = vi.hoisted(() => vi.fn(async () => 'wp1'));
vi.mock('../../src/lib/markups', () => ({ addWaypoint }));

import OfficialRecordButton from '../../src/components/OfficialRecordButton.vue';
import ParcelCard from '../../src/components/ParcelCard.vue';
import SearchPinCard from '../../src/components/SearchPinCard.vue';
import { mapBus } from '../../src/lib/mapBus';
import { BUILTIN_SOURCES } from '../../src/lib/sources';

const row = (over: Partial<FeatureRow>): FeatureRow => ({
  key: 'tn:1', kind: 'parcel', source_id: 'tn', owner: 'DOE JANE & DOE JOHN', owner2: null, mail: null,
  site: '456 SAMPLE LN', acres: 18.92, parcel_no: 'DEMO-0001', county: 'Exampleton', value: null, legal: null, cls: 'private', access: null,
  unit_name: null, attrs: JSON.stringify({ LINK_TPAD: 'https://assessment.cot.tn.gov/TPAD/Parcel/GIS?gislink=DEMO-0001' }),
  geom: '{}', minx: 0, miny: 0, maxx: 0, maxy: 0, updated: 0, ...over,
});
const button = (w: ReturnType<typeof mount>, text: string) => w.findAll('button').find((b) => b.text().includes(text));

beforeEach(() => {
  push.mockClear();
  openExternal.mockClear();
  rows.atPoint = [];
  rows.byKey = {};
});

describe('<SearchPinCard>', () => {
  const pin = { coord: [-84.86, 36.07] as [number, number], label: '36.07000, -84.86000' };

  test('shows the parcel under the pin, never its owner', async () => {
    rows.atPoint = [row({ mail: '123 EXAMPLE RD, ANYTOWN, TN 00000' })];
    const w = mount(SearchPinCard, { props: { pin } });
    expect(w.text()).toContain('Dropped pin');
    await flushPromises();
    expect(w.text()).toContain('Parcel DEMO-0001');
    expect(w.text()).toContain('Exampleton');
    expect(w.text()).not.toContain('DOE');
    expect(w.text()).not.toContain('ANYTOWN');
    expect(w.text()).toMatch(/Private land · 18\.9 ac/i);
    expect(w.emitted('land')!.at(-1)).toEqual(['tn:1']);
    expect(button(w, 'Find contact')).toBeUndefined();
    await button(w, 'Details')!.trigger('click');
    expect(push).toHaveBeenCalledWith('/parcel/tn%3A1');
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
    rows.atPoint = [row({ parcel_no: '42-7' })];
    mapBus.bumpData();
    await flushPromises();
    expect(w.text()).toContain('Parcel 42-7');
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
    expect(push).toHaveBeenCalledWith({ path: '/waypoint/new', query: { lon: '-84.8600000', lat: '36.0700000' } });
    expect(addWaypoint).not.toHaveBeenCalled();
  });

  test('a named search result keeps its name for the new waypoint', async () => {
    const w = mount(SearchPinCard, { props: { pin: { ...pin, label: 'Sparta' } } });
    await flushPromises();
    await button(w, 'Save waypoint')!.trigger('click');
    expect(push).toHaveBeenCalledWith({ path: '/waypoint/new', query: { lon: '-84.8600000', lat: '36.0700000', name: 'Sparta' } });
  });
});

describe('<ParcelCard>', () => {
  test('private parcel: acres, parcel ID, county and the official record button; no owner or address', async () => {
    rows.byKey['tn:1'] = row({ mail: '789 SAMPLE RD, ANYTOWN, TN 00000', value: 120000, legal: 'LOT 4' });
    const w = mount(ParcelCard, { props: { featureKey: 'tn:1' } });
    await flushPromises();
    expect(w.text()).toContain('Parcel DEMO-0001');
    expect(w.text()).toMatch(/Private land · 18\.9 ac/);
    expect(w.text()).toContain('Exampleton');
    for (const bad of ['DOE', '789 SAMPLE', 'SAMPLE LN', '120', 'LOT 4', 'Copy address', 'Find contact']) expect(w.text()).not.toContain(bad);
    await button(w, 'Who owns this?')!.trigger('click');
    expect(openExternal).toHaveBeenCalledWith('https://assessment.cot.tn.gov/TPAD/Parcel/GIS?gislink=DEMO-0001');
    await button(w, 'Details')!.trigger('click');
    expect(push).toHaveBeenCalledWith('/parcel/tn%3A1');
  });

  test('public land: unit name and access; no official record button', async () => {
    rows.byKey['padus:1'] = row({ key: 'padus:1', kind: 'public', cls: 'usfs', owner: 'U.S. Forest Service', unit_name: 'Cherokee National Forest', access: 'OA' });
    const w = mount(ParcelCard, { props: { featureKey: 'padus:1' } });
    await flushPromises();
    expect(w.text()).toContain('Cherokee National Forest');
    expect(w.text()).toMatch(/U\.S\. Forest Service · Open Access/);
    expect(button(w, 'Who owns this?')).toBeUndefined();
  });
});

describe('<OfficialRecordButton>', () => {
  const tn = BUILTIN_SOURCES.find((s) => s.id === 'tn')!;

  test('opens the record link from the data, naming the record and site', async () => {
    const w = mount(OfficialRecordButton, { props: { f: row({}), src: tn } });
    expect(w.text()).toContain('Who owns this? Open the official record');
    expect(w.text()).toContain('State tax record (TPAD)');
    expect(w.text()).toContain('assessment.cot.tn.gov');
    await w.find('button').trigger('click');
    expect(openExternal).toHaveBeenCalledWith('https://assessment.cot.tn.gov/TPAD/Parcel/GIS?gislink=DEMO-0001');
  });

  test('no official page: points to the county assessor', () => {
    const w = mount(OfficialRecordButton, { props: { f: row({ attrs: JSON.stringify({ LINK_TPAD: 'javascript:alert(1)' }) }), src: tn } });
    expect(w.find('button').exists()).toBe(false);
    expect(w.text()).toContain('Ask the county assessor’s office');
  });
});
