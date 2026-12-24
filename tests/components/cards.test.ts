import { flushPromises, mount } from '@vue/test-utils';
import type { FeatureRow } from '../../src/lib/db';

// ---- boundaries ----
const push = vi.fn();
vi.mock('@ionic/vue', () => ({ useIonRouter: () => ({ push }) }));
const openExternal = vi.hoisted(() => vi.fn(async () => true));
vi.mock('../../src/lib/platform/share', () => ({ copyText: vi.fn(async () => {}), openUrl: vi.fn(), openExternal }));
vi.mock('../../src/lib/landData', async () => ({ allSources: async () => (await import('../../src/lib/sources')).BUILTIN_SOURCES }));
const rows: { atPoint: FeatureRow[]; byKey: Record<string, FeatureRow>; publics: FeatureRow[] | Error } = vi.hoisted(() => ({ atPoint: [], byKey: {}, publics: [] }));
vi.mock('../../src/lib/db', () => ({
  featuresAtPoint: vi.fn(async () => rows.atPoint),
  getFeature: vi.fn(async (k: string) => rows.byKey[k] ?? null),
  publicLandInBbox: vi.fn(async () => {
    if (rows.publics instanceof Error) throw rows.publics;
    return rows.publics;
  }),
}));
const choose = vi.hoisted(() => vi.fn(async (..._a: unknown[]): Promise<string | null> => 'walk'));
vi.mock('../../src/composables/dialogs', () => ({ choose }));
const openInMapApp = vi.hoisted(() => vi.fn());
vi.mock('../../src/composables/mapApp', () => ({ openInMapApp }));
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
  rows.publics = [];
});

describe('<SearchPinCard>', () => {
  const pin = { coord: [-88.26, 35.57] as [number, number], label: '35.57000, -88.26000' };

  test('shows the parcel under the pin, never its owner', async () => {
    rows.atPoint = [row({ mail: '123 EXAMPLE RD, ANYTOWN, TN 00000' })];
    const w = mount(SearchPinCard, { props: { pin } });
    expect(w.text()).toContain('Dropped pin');
    await flushPromises();
    expect(w.text()).toContain('Parcel DEMO-0001');
    expect(w.text()).toContain('Exampleton');
    expect(w.text()).not.toContain('DOE');
    expect(w.text()).not.toContain('ANYTOWN');
    expect(w.text()).toMatch(/Tax parcel · 18\.9 ac/i);
    expect(w.text()).not.toMatch(/private/i);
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
    rows.atPoint = [row({ kind: 'public', cls: 'state', owner: 'Tennessee Wildlife Resources Agency', unit_name: 'Example Creek WMA', access: 'OA', acres: 77699 })];
    const w = mount(SearchPinCard, { props: { pin } });
    await flushPromises();
    expect(w.text()).toContain('Example Creek WMA');
    expect(w.text()).toContain('Open Access');
    expect(button(w, 'Find contact')).toBeUndefined();
  });

  test('a named search result keeps its label; close clears', async () => {
    const w = mount(SearchPinCard, { props: { pin: { ...pin, label: 'Exampleton' } } });
    expect(w.text()).toContain('Exampleton');
    await w.find('[aria-label="Remove pin"]').trigger('click');
    expect(w.emitted('close')).toBeTruthy();
  });

  test('Mark spot opens an unsaved waypoint at the pin (saved only from the editor)', async () => {
    const w = mount(SearchPinCard, { props: { pin } });
    await flushPromises();
    await button(w, 'Mark spot')!.trigger('click');
    await flushPromises();
    expect(push).toHaveBeenCalledWith({ path: '/spot/new', query: { lon: '-88.2600000', lat: '35.5700000' } });
    expect(addWaypoint).not.toHaveBeenCalled();
  });

  test('a named search result keeps its name for the new waypoint', async () => {
    const w = mount(SearchPinCard, { props: { pin: { ...pin, label: 'Exampleton' } } });
    await flushPromises();
    await button(w, 'Mark spot')!.trigger('click');
    expect(push).toHaveBeenCalledWith({ path: '/spot/new', query: { lon: '-88.2600000', lat: '35.5700000', name: 'Exampleton' } });
    expect(w.emitted('close')).toBeTruthy(); // the pin goes: the new spot marks the place
  });

  describe('the same action row as the land card', () => {
    beforeEach(() => {
      mapBus.reset();
      choose.mockClear();
    });
    test('Navigate, Mark spot, Measure, Save offline; Details only on land', async () => {
      const w = mount(SearchPinCard, { props: { pin } });
      await flushPromises();
      expect(w.findAll('.place-acts .act').map((b) => b.text())).toEqual(['Navigate', 'Mark spot', 'Measure', 'Save offline']);
      rows.atPoint = [row({})];
      mapBus.bumpData();
      await flushPromises();
      expect(w.findAll('.place-acts .act').map((b) => b.text())).toEqual(['Navigate', 'Mark spot', 'Measure', 'Save offline', 'Details']);
    });
    test('Navigate goes to the pin, named by its label; Measure starts at the pin', async () => {
      const w = mount(SearchPinCard, { props: { pin: { ...pin, label: 'Exampleton' } } });
      await flushPromises();
      await w.get('[data-test=land-nav]').trigger('click');
      await vi.waitFor(() => expect(mapBus.navTarget).toMatchObject({ name: 'Exampleton', coord: pin.coord, mode: 'walk' }));
      await w.get('[data-test=land-measure]').trigger('click');
      expect(w.emitted('measure')![0]).toEqual([pin.coord]);
    });
    test('Navigate on a parcel names the pin, never the owner', async () => {
      rows.atPoint = [row({})];
      const w = mount(SearchPinCard, { props: { pin } });
      await flushPromises();
      await w.get('[data-test=land-nav]').trigger('click');
      await vi.waitFor(() => expect(mapBus.navTarget).not.toBeNull());
      expect(JSON.stringify(mapBus.navTarget)).not.toContain('DOE');
      expect(String(choose.mock.calls[0][0])).not.toContain('DOE');
    });
    test('Save offline frames about 3 km around the pin in the offline-area picker', async () => {
      const w = mount(SearchPinCard, { props: { pin } });
      await flushPromises();
      await w.get('[data-test=land-offline]').trigger('click');
      expect(mapBus.mode).toBe('selectArea');
      const b = mapBus.flyTarget!.bbox!;
      expect((b[0] + b[2]) / 2).toBeCloseTo(pin.coord[0]);
      expect((b[1] + b[3]) / 2).toBeCloseTo(pin.coord[1]);
      expect(b[3] - b[1]).toBeCloseTo(3 / 111.32);
    });
    test('Copy copies the coordinates', async () => {
      const w = mount(SearchPinCard, { props: { pin } });
      await w.get('[data-test=pin-copy]').trigger('click');
      await flushPromises();
      expect(w.get('[data-test=pin-copy]').text()).toContain('Copied');
    });
  });
});

describe('<ParcelCard>', () => {
  test('tax parcel: acres, parcel ID, county and the official record button; no owner or address', async () => {
    rows.byKey['tn:1'] = row({ mail: '789 SAMPLE RD, ANYTOWN, TN 00000', value: 120000, legal: 'LOT 4' });
    const w = mount(ParcelCard, { props: { featureKey: 'tn:1' } });
    await flushPromises();
    expect(w.text()).toContain('Parcel DEMO-0001');
    expect(w.text()).toMatch(/Tax parcel · 18\.9 ac/);
    expect(w.text()).not.toMatch(/private|public land/i);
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

describe('<ParcelCard> actions (no dead end)', () => {
  const at: [number, number] = [-84.86, 36.08];
  beforeEach(() => {
    mapBus.reset();
    choose.mockClear();
    openInMapApp.mockClear();
  });
  const card = async (over: Partial<FeatureRow> = {}) => {
    rows.byKey['tn:1'] = row({ minx: -84.9, miny: 36.0, maxx: -84.8, maxy: 36.1, ...over });
    const w = mount(ParcelCard, { props: { featureKey: 'tn:1', at } });
    await flushPromises();
    return w;
  };
  test('Navigate, Mark spot, Measure, Save offline and Details, in one row', async () => {
    const w = await card();
    expect(w.findAll('.place-acts .act').map((b) => b.text())).toEqual(['Navigate', 'Mark spot', 'Measure', 'Save offline', 'Details']);
  });
  test('Mark spot opens an unsaved spot at the tapped point; Measure starts there', async () => {
    const w = await card();
    await w.get('[data-test=land-mark]').trigger('click');
    expect(push).toHaveBeenCalledWith({ path: '/spot/new', query: { lon: '-84.8600000', lat: '36.0800000' } });
    await w.get('[data-test=land-measure]').trigger('click');
    expect(w.emitted('measure')![0]).toEqual([at]);
  });
  test('Navigate: a travel mode, then the line to the tapped point, named by parcel ID, never the owner', async () => {
    const w = await card();
    mapBus.select('tn:1', at);
    await w.get('[data-test=land-nav]').trigger('click');
    await vi.waitFor(() => expect(mapBus.navTarget).toEqual({ id: 'land:tn:1', name: 'Parcel DEMO-0001', coord: at, mode: 'walk' }));
    expect(String(choose.mock.calls[0][0])).toBe('Navigate to Parcel DEMO-0001');
    expect(mapBus.selectedKey).toBeNull(); // the card closes for the navigation banner
    expect(openInMapApp).not.toHaveBeenCalled();
    choose.mockResolvedValueOnce('truck');
    await w.get('[data-test=land-nav]').trigger('click');
    await vi.waitFor(() => expect(openInMapApp).toHaveBeenCalledWith(expect.objectContaining({ name: 'Parcel DEMO-0001' })));
  });
  test('Save offline frames the whole piece in the offline-area picker', async () => {
    const w = await card();
    await w.get('[data-test=land-offline]').trigger('click');
    expect(mapBus.mode).toBe('selectArea');
    expect(mapBus.flyTarget).toMatchObject({ bbox: [-84.9, 36.0, -84.8, 36.1] });
    expect(mapBus.selectedKey).toBeNull();
  });
  test('the tapped point is kept with the selection; a fly with a center (a search) gives one too', () => {
    mapBus.select('tn:1', at);
    expect(mapBus.selectedAt).toEqual(at);
    mapBus.select(null, at);
    expect(mapBus.selectedAt).toBeNull();
    mapBus.flyTo({ center: at, selectKey: 'tn:1' });
    expect(mapBus.selectedAt).toEqual(at);
    mapBus.flyTo({ bbox: [0, 0, 1, 1], selectKey: 'tn:1' });
    expect(mapBus.selectedAt).toBeNull();
  });
});

describe('<ParcelCard> public or tax parcel', () => {
  /** A 1 x 1 square (degrees) at [x, y]. */
  const square = (x: number, y: number, d = 1) => JSON.stringify({ type: 'Polygon', coordinates: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]] });
  const parcel = row({ geom: square(0.2, 0.2, 0.5), minx: 0.2, miny: 0.2, maxx: 0.7, maxy: 0.7 });
  const padus = row({ key: 'padus:9', kind: 'public', source_id: 'padus', cls: 'state', owner: 'State Fish & Wildlife', unit_name: 'Example Creek Wildlife Management Area', acres: 80000, geom: square(0, 0, 1), minx: 0, miny: 0, maxx: 1, maxy: 1 });
  const twra = row({ key: 'twra:9', kind: 'public', source_id: 'twra', cls: 'state', owner: 'Tennessee Wildlife Resources Agency', unit_name: 'Example Creek WMA', acres: 77000, geom: square(0.1, 0.1, 0.8), minx: 0.1, miny: 0.1, maxx: 0.9, maxy: 0.9 });
  const mount1 = async () => {
    rows.byKey['tn:1'] = parcel;
    const w = mount(ParcelCard, { props: { featureKey: 'tn:1' } });
    await flushPromises();
    return w;
  };

  test('public via PAD-US: "Public land", the unit and manager, and the check note', async () => {
    rows.publics = [padus];
    const w = await mount1();
    expect(w.text()).toMatch(/Public land · 18\.9 ac/);
    expect(w.find('[data-test="public-land"]').text()).toContain('Example Creek Wildlife Management Area (State Fish & Wildlife)');
    expect(w.text()).toContain('check the boundary on the ground and your state’s regulations');
    expect(w.text()).not.toMatch(/private/i);
  });

  test('public via TWRA: the more specific WMA is named', async () => {
    rows.publics = [padus, twra];
    const w = await mount1();
    expect(w.text()).toMatch(/Public land · 18\.9 ac/);
    expect(w.find('[data-test="public-land"]').text()).toContain('Example Creek WMA (Tennessee Wildlife Resources Agency)');
  });

  test('no public-land match: "Tax parcel"', async () => {
    rows.publics = [row({ ...padus, geom: square(5, 5), minx: 5, miny: 5, maxx: 6, maxy: 6 })];
    const w = await mount1();
    expect(w.text()).toMatch(/Tax parcel · 18\.9 ac/);
    expect(w.find('[data-test="public-land"]').exists()).toBe(false);
    expect(w.text()).not.toMatch(/private|public land/i);
  });

  test('only partly covered by public land: "Tax parcel"', async () => {
    rows.publics = [row({ ...padus, geom: square(0, 0, 0.45), maxx: 0.45, maxy: 0.45 })];
    const w = await mount1();
    expect(w.text()).toMatch(/Tax parcel/);
    expect(w.text()).not.toMatch(/public land/i);
  });

  test('public-land data fails to load: "Tax parcel", never "Public land"', async () => {
    rows.publics = new Error('database is locked');
    const w = await mount1();
    expect(w.text()).toMatch(/Tax parcel · 18\.9 ac/);
    expect(w.text()).not.toMatch(/public land|private/i);
  });

  test('search pin on a parcel inside public land says "Public land"; outside it, "Tax parcel"', async () => {
    rows.atPoint = [parcel, twra];
    const w = mount(SearchPinCard, { props: { pin: { coord: [0.5, 0.5], label: '0.50000, 0.50000' } } });
    await flushPromises();
    expect(w.text()).toMatch(/Public land · 18\.9 ac/);
    expect(w.text()).toContain('Example Creek WMA (Tennessee Wildlife Resources Agency)');
    rows.atPoint = [parcel];
    const v = mount(SearchPinCard, { props: { pin: { coord: [0.5, 0.5], label: '0.50000, 0.50000' } } });
    await flushPromises();
    expect(v.text()).toMatch(/Tax parcel · 18\.9 ac/);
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
