import type { FeatureRow } from '../../src/lib/db';
import { GOV_LINKS, officialLookup } from '../../src/lib/govLinks';
import { BUILTIN_SOURCES, type DataSource } from '../../src/lib/sources';

const row = (over: Partial<FeatureRow> = {}): FeatureRow => ({
  key: 'x:1', kind: 'parcel', source_id: 'x', owner: null, owner2: null, mail: null, site: null, acres: 10,
  parcel_no: '12-34 A', county: 'Wake', value: null, legal: null, cls: 'private', access: null, unit_name: null,
  attrs: '{}', geom: '{}', minx: -78.7, miny: 35.7, maxx: -78.6, maxy: 35.8, updated: 0, ...over,
});
const src = (over: Partial<DataSource> = {}): DataSource =>
  ({ id: 'x', name: 'X', kind: 'parcel', url: '', coverage: 'XX', bbox: [0, 0, 0, 0], fields: { parcelId: 'P' }, attribution: '', ...over }) as DataSource;

afterEach(() => {
  delete GOV_LINKS.x;
});

test("the source's own record link comes first", () => {
  GOV_LINKS.x = { kind: 'map', template: 'https://gov.example/?c={lon},{lat}', label: 'Map', site: 'State' };
  const s = src({ recordLinkField: 'LINK', recordLinkLabel: 'County record' });
  expect(officialLookup(row({ attrs: '{"LINK":"https://county.gov/p/1"}' }), s)).toMatchObject({ url: 'https://county.gov/p/1', label: 'County record', kind: 'parcel' });
  // a missing or non-web link falls back to the template
  expect(officialLookup(row({ attrs: '{"LINK":"javascript:alert(1)"}' }), s)?.url).toBe('https://gov.example/?c=-78.650000,35.750000');
});

test('templates fill in the parcel ID, county and center', () => {
  GOV_LINKS.x = { kind: 'parcel', template: 'https://gov.example/{county}/{id}', label: 'Record', site: 'County' };
  expect(officialLookup(row(), src())?.url).toBe('https://gov.example/Wake/12-34%20A');
  // no parcel ID: no link rather than a broken one
  expect(officialLookup(row({ parcel_no: null }), src())).toBeNull();
});

test('public land and unknown sources get no link', () => {
  GOV_LINKS.x = { kind: 'map', template: 'https://gov.example/?c={lon},{lat}', label: 'Map', site: 'State' };
  expect(officialLookup(row({ kind: 'public' }), src())).toBeNull();
  expect(officialLookup(row(), null)).toBeNull();
});

test('every link is to a government site over https', () => {
  for (const [id, g] of Object.entries(GOV_LINKS)) {
    expect(BUILTIN_SOURCES.some((s) => s.id === id), id).toBe(true);
    expect(g.template, id).toMatch(/^https:\/\//);
    expect(g.template, id).not.toMatch(/regrid|acres\.com|landglide|onxmaps|county-office|publicrecords|thatsthem|truepeople|fastpeople/i);
  }
});

describe('built-in links', () => {
  const builtin = (id: string) => BUILTIN_SOURCES.find((s) => s.id === id)!;

  test('Texas opens the county appraisal district page by county name', () => {
    expect(officialLookup(row({ source_id: 'tx', county: 'FORT BEND' }), builtin('tx'))?.url).toBe(
      'https://comptroller.texas.gov/taxes/property-tax/county-directory/fortbend.php',
    );
  });

  test('Delaware picks the county record site', () => {
    expect(officialLookup(row({ source_id: 'de', county: 'Sussex', parcel_no: '233-6.00-75.00' }), builtin('de'))?.url).toContain('sussexcountyde.gov');
    expect(officialLookup(row({ source_id: 'de', county: 'New Castle', parcel_no: '0600100001' }), builtin('de'))?.url).toBe(
      'https://www3.newcastlede.gov/parcel/Details/Default.aspx?ParcelNum=0600100001',
    );
    expect(officialLookup(row({ source_id: 'de', county: 'Elsewhere' }), builtin('de'))).toBeNull();
  });

  test('New Jersey, with no parcel ID or county, still gets the county tax board list', () => {
    expect(officialLookup(row({ source_id: 'nj', parcel_no: null, county: null }), builtin('nj'))).toMatchObject({ kind: 'directory' });
  });

  test('every built-in parcel source has a way to the official record', () => {
    for (const s of BUILTIN_SOURCES.filter((x) => x.kind === 'parcel')) {
      expect(!!s.recordLinkField || !!GOV_LINKS[s.id], s.id).toBe(true);
    }
  });
});
