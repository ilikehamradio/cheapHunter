import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { FeatureRow } from '../../src/lib/db';

// ---- native boundaries ----
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('@maplibre/maplibre-react-native', () => ({ Marker: ({ children }: { children: React.ReactNode }) => children }));
const mockRows: { atPoint: FeatureRow[]; byKey: Record<string, FeatureRow> } = { atPoint: [], byKey: {} };
jest.mock('../../src/lib/db', () => ({
  featuresAtPoint: jest.fn(async () => mockRows.atPoint),
  getFeature: jest.fn(async (k: string) => mockRows.byKey[k] ?? null),
}));
jest.mock('../../src/lib/markups', () => ({ addWaypoint: jest.fn(async () => 'wp1') }));

import { OwnerLookupSection } from '../../src/components/OwnerLookup';
import { ParcelCard } from '../../src/components/ParcelCard';
import { SearchPinCard } from '../../src/components/SearchPin';
import { useMapBus } from '../../src/lib/mapBus';
import { BUILTIN_SOURCES } from '../../src/lib/sources';

const row = (over: Partial<FeatureRow>): FeatureRow => ({
  key: 'tn:1', kind: 'parcel', source_id: 'tn', owner: 'KIRBY JAMES T & LILLIAN L & TOMMY KIRBY', owner2: null, mail: null,
  site: 'REX LN', acres: 18.92, parcel_no: '093 057 03001', county: 'White', value: null, legal: null, cls: 'private', access: null,
  unit_name: null, attrs: JSON.stringify({ LINK_TPAD: 'https://assessment.cot.tn.gov/TPAD/Parcel/GIS?gislink=093057' }),
  geom: '{}', minx: 0, miny: 0, maxx: 0, maxy: 0, updated: 0, ...over,
});

beforeEach(() => {
  mockPush.mockClear();
  mockRows.atPoint = [];
  mockRows.byKey = {};
});

describe('<SearchPinCard>', () => {
  const pin = { coord: [-85.36, 35.918] as [number, number], label: '35.91800, -85.36000' };

  test('shows the owner of the parcel under the pin with Find contact', async () => {
    mockRows.atPoint = [row({})];
    const onLand = jest.fn();
    await render(<SearchPinCard pin={pin} onClose={() => {}} onLand={onLand} />);
    expect(screen.getByText('Dropped pin')).toBeTruthy();
    await screen.findByText('KIRBY JAMES T & LILLIAN L & TOMMY KIRBY');
    expect(screen.getByText(/Private land · 18\.9 ac/i)).toBeTruthy();
    expect(onLand).toHaveBeenLastCalledWith('tn:1');
    fireEvent.press(screen.getByText('Find contact'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/parcel/[key]', params: { key: 'tn:1', focus: 'contact' } });
  });

  test('says when nothing is stored there yet', async () => {
    await render(<SearchPinCard pin={pin} onClose={() => {}} />);
    await screen.findByText(/No land record here yet/);
    expect(screen.queryByText('Find contact')).toBeNull();
  });

  test('re-checks when land data arrives later (dataVersion bump)', async () => {
    await render(<SearchPinCard pin={pin} onClose={() => {}} />);
    await screen.findByText(/No land record here yet/);
    mockRows.atPoint = [row({ owner: 'HARDIE PAMELA ANN' })];
    await act(async () => useMapBus.getState().bumpData());
    await screen.findByText('HARDIE PAMELA ANN');
  });

  test('public land shows the agency and access, without Find contact', async () => {
    mockRows.atPoint = [row({ kind: 'public', cls: 'state', owner: 'Tennessee Wildlife Resources Agency', unit_name: 'Catoosa WMA', access: 'OA', acres: 77699 })];
    await render(<SearchPinCard pin={pin} onClose={() => {}} />);
    await screen.findByText('Catoosa WMA');
    expect(screen.getByText('Open Access')).toBeTruthy();
    expect(screen.queryByText('Find contact')).toBeNull();
  });

  test('a named search result keeps its label; close clears', async () => {
    const onClose = jest.fn();
    await render(<SearchPinCard pin={{ ...pin, label: 'Sparta' }} onClose={onClose} />);
    expect(screen.getByText('Sparta')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Remove pin'));
    expect(onClose).toHaveBeenCalled();
  });
});

describe('<ParcelCard>', () => {
  test('private parcel: owner, mailing address, Details + Find contact', async () => {
    mockRows.byKey['nc:42'] = row({ key: 'nc:42', source_id: 'nc', owner: 'UPCHURCH, SHERRY B', mail: '6012 CLINT CAVINESS RD, RAMSEUR, NC, 27316', acres: 68.3 });
    await render(<ParcelCard featureKey="nc:42" onClose={() => {}} />);
    await screen.findByText('UPCHURCH, SHERRY B');
    expect(screen.getByText(/Mail: 6012 CLINT CAVINESS RD/)).toBeTruthy();
    expect(screen.getByText('Copy address')).toBeTruthy();
    fireEvent.press(screen.getByText('Find contact'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/parcel/[key]', params: { key: 'nc:42', focus: 'contact' } });
  });

  test('public land: unit name and access; no contact actions', async () => {
    mockRows.byKey['padus:1'] = row({ key: 'padus:1', kind: 'public', cls: 'usfs', owner: 'U.S. Forest Service', unit_name: 'Cherokee National Forest', access: 'OA' });
    await render(<ParcelCard featureKey="padus:1" onClose={() => {}} />);
    await screen.findByText('Cherokee National Forest');
    expect(screen.getByText(/U\.S\. Forest Service · Open Access/)).toBeTruthy();
    expect(screen.queryByText('Find contact')).toBeNull();
  });
});

describe('<OwnerLookupSection>', () => {
  const tn = BUILTIN_SOURCES.find((s) => s.id === 'tn')!;
  const nc = BUILTIN_SOURCES.find((s) => s.id === 'nc')!;

  test('Tennessee: official TPAD record first, then each owner', async () => {
    await render(<OwnerLookupSection f={row({})} src={tn} />);
    expect(screen.getByText('Owners: James T Kirby · Lillian L Kirby · Tommy Kirby')).toBeTruthy();
    const titles = screen.getAllByText(/^(Official record|James T Kirby|Lillian L Kirby|Tommy Kirby|County records)$/).map((n) => n.props.children);
    expect(titles).toEqual(['Official record', 'James T Kirby', 'Lillian L Kirby', 'Tommy Kirby', 'County records']);
    expect(screen.getByText('State tax record (TPAD)')).toBeTruthy();
  });

  test('NC: mailing city shown; no official-record group', async () => {
    await render(<OwnerLookupSection f={row({ source_id: 'nc', owner: 'UPCHURCH, SHERRY B', mail: '6012 CLINT CAVINESS RD, RAMSEUR, NC, 27316', attrs: '{}' })} src={nc} />);
    expect(screen.getByText(/Mailing: Ramseur, NC 27316/)).toBeTruthy();
    expect(screen.queryByText('Official record')).toBeNull();
    expect(screen.getAllByText('TruePeopleSearch')).toHaveLength(1);
  });

  test('business owner gets registry lookups', async () => {
    await render(<OwnerLookupSection f={row({ owner: 'AVIAGEN INC', attrs: '{}' })} src={tn} />);
    expect(screen.getByText(/business or trust/)).toBeTruthy();
    expect(screen.getByText('Business registration')).toBeTruthy();
    expect(screen.queryByText('TruePeopleSearch')).toBeNull();
  });

  test('renders nothing when there is no owner', async () => {
    await render(<OwnerLookupSection f={row({ owner: null })} src={tn} />);
    expect(screen.toJSON()).toBeNull();
  });

  test('only https record links are used', async () => {
    await render(<OwnerLookupSection f={row({ attrs: JSON.stringify({ LINK_TPAD: 'javascript:alert(1)' }) })} src={tn} />);
    await waitFor(() => expect(screen.queryByText('State tax record (TPAD)')).toBeNull());
  });
});
