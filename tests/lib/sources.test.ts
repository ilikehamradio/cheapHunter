import {
  bboxIntersects, BUILTIN_SOURCES, guessFieldMap, guessRecordLinkField, outFieldsFor, recordLinkAttrs, safeCustomField, sanitizeCustomSource,
  sourceSummary, USER_AGENT, type DataSource,
} from '../../src/lib/sources';

describe('built-in source registry', () => {
  test('ids are unique and URL-safe', () => {
    const ids = BUILTIN_SOURCES.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    ids.forEach((id) => expect(id).toMatch(/^[a-z0-9-]+$/));
  });

  test.each(BUILTIN_SOURCES.map((s) => [s.id, s] as const))('%s is a well-formed layer definition', (_id, s) => {
    expect(s.url).toMatch(/^https:\/\/.+\/(FeatureServer|MapServer)\/\d+$/);
    const [w, so, e, n] = s.bbox;
    expect(w).toBeLessThan(e);
    expect(so).toBeLessThan(n);
    expect(w).toBeGreaterThanOrEqual(-180);
    expect(n).toBeLessThanOrEqual(72);
    expect(s.attribution.length).toBeGreaterThan(5);
    expect(['parcel', 'public']).toContain(s.kind);
    if (s.protocol === 'identify') expect(s.url).toMatch(/\/MapServer\/\d+$/);
    if (s.kind === 'parcel') {
      expect(s.coverage).toMatch(/^[A-Z]{2}$/);
      // parcels map nothing about owners
      expect(Object.keys(s.fields).every((k) => ['acres', 'sqft', 'parcelId', 'county'].includes(k))).toBe(true);
      expect(s.extraFields).toBeUndefined();
    }
  });

  test('every state parcel bbox sits inside the US (lower 48 or Hawaii)', () => {
    for (const s of BUILTIN_SOURCES.filter((x) => x.kind === 'parcel')) {
      const lower48 = bboxIntersects(s.bbox, [-125, 24, -66, 50]);
      const hawaii = bboxIntersects(s.bbox, [-161, 18, -154, 23]);
      expect(lower48 || hawaii).toBe(true);
    }
  });
});

describe('sourceSummary', () => {
  const by = (id: string) => BUILTIN_SOURCES.find((s) => s.id === id)!;
  test.each([
    ['padus', 'Public land nationwide'],
    ['nc', 'Property lines and parcel IDs'],
    ['tn', 'Property lines · links to State tax record (TPAD)'],
    ['nj', 'Property lines only (state privacy law)'],
  ])('%s → %s', (id, text) => expect(sourceSummary(by(id))).toBe(text));

  test('never mentions owners', () => {
    for (const s of BUILTIN_SOURCES) expect(sourceSummary(s)).not.toMatch(/owner/i);
  });
});

describe('outFieldsFor', () => {
  test('parcels: object id, parcel ID, county, acres and record link only', () => {
    const nc = BUILTIN_SOURCES.find((s) => s.id === 'nc')!;
    expect(outFieldsFor(nc).sort()).toEqual(['cntyname', 'gisacres', 'objectid', 'parno'].sort());
    const tn = BUILTIN_SOURCES.find((s) => s.id === 'tn')!;
    expect(outFieldsFor(tn).sort()).toEqual(['COUNTY_NAME', 'DEEDAC', 'LINK_TPAD', 'OBJECTID', 'PARCELID'].sort());
  });

  test('a custom parcel layer saved with owner fields by an older version asks for none of them', () => {
    const s = {
      kind: 'parcel',
      fields: { owner: ['OWNER'], owner2: ['OWNER2'], mail: ['MAIL'], site: ['SITUS'], value: 'VAL', legal: 'LEGAL', parcelId: 'PIN' },
      extraFields: ['OWNER_AGE'],
    } as unknown as DataSource;
    expect(outFieldsFor(s)).toEqual(['OBJECTID', 'PIN']);
  });

  test('public land keeps the fields the app uses, and no others', () => {
    const padus = BUILTIN_SOURCES.find((s) => s.id === 'padus')!;
    expect(outFieldsFor(padus)).toEqual(expect.arrayContaining(['Own_Name', 'Mang_Name', 'Unit_Nm', 'Loc_Mang']));
    for (const f of ['Loc_Own', 'Comments', 'Own_Type', 'GAP_Sts', 'Date_Est', 'Loc_Nm']) expect(outFieldsFor(padus)).not.toContain(f);
  });

  test("never asks for every attribute ('*'), whatever a source holds", () => {
    const s = { kind: 'public', fields: { owner: ['*'], acres: '*', unitName: 'NAME,OWNER' }, extraFields: ['*', 'A B'], idField: '*' } as unknown as DataSource;
    expect(outFieldsFor(s)).toEqual([]);
    expect(outFieldsFor({ ...s, kind: 'parcel' })).toEqual([]);
  });
});

describe('recordLinkAttrs', () => {
  const tn = BUILTIN_SOURCES.find((s) => s.id === 'tn')!;
  test('keeps only an http(s) record link', () => {
    expect(recordLinkAttrs(tn, { LINK_TPAD: 'https://assessment.cot.tn.gov/x?id=1', OWNER: 'A' })).toEqual({ LINK_TPAD: 'https://assessment.cot.tn.gov/x?id=1' });
    expect(recordLinkAttrs(tn, { LINK_TPAD: 'javascript:alert(1)' })).toEqual({});
    expect(recordLinkAttrs(tn, { link_tpad: 'http://a.gov/1' })).toEqual({ LINK_TPAD: 'http://a.gov/1' });
    expect(recordLinkAttrs(BUILTIN_SOURCES.find((s) => s.id === 'nc')!, { URL: 'https://a.gov' })).toEqual({});
  });
});

describe('bboxIntersects', () => {
  test.each([
    [[0, 0, 10, 10], [5, 5, 15, 15], true],
    [[0, 0, 10, 10], [10, 10, 20, 20], true], // touching corners count
    [[0, 0, 10, 10], [11, 0, 20, 10], false],
    [[0, 0, 10, 10], [2, 2, 3, 3], true], // contained
  ])('%j vs %j → %p', (a, b, out) => {
    expect(bboxIntersects(a as any, b as any)).toBe(out);
    expect(bboxIntersects(b as any, a as any)).toBe(out);
  });
});

describe('guessFieldMap for user-added county layers', () => {
  test('NC OneMap schema: acres, parcel ID and county, never owner fields', () => {
    const m = guessFieldMap(['objectid', 'parno', 'ownname', 'ownname2', 'mailadd', 'mcity', 'mstate', 'mzip', 'siteadd', 'gisacres', 'parval', 'cntyname', 'legdecfull']);
    expect(m).toEqual({ acres: 'gisacres', parcelId: 'parno', county: 'cntyname' });
  });

  test('typical county CAMA schema (upper case)', () => {
    const m = guessFieldMap(['OBJECTID', 'PIN', 'OWNER_NAME', 'OWNER_ADDR', 'SITUS_ADDR', 'CALC_ACRES', 'TOTAL_VALUE']);
    expect(m).toEqual({ acres: 'CALC_ACRES', parcelId: 'PIN', county: undefined });
  });

  test.each(['PARCEL_ADDR', 'PARCELOWNER', 'PARCEL_VALUE', 'PARCEL_SITUS', 'PARCEL_LEGAL', 'PARCEL_DESC', 'PARCEL_SALE', 'PARCEL_DEED', 'PARCEL_NAME', 'TAX_PARCEL'])(
    'never maps %s to the parcel ID',
    (bad) => {
      expect(guessFieldMap(['OBJECTID', bad]).parcelId).toBeUndefined();
      expect(safeCustomField('parcelId', bad)).toBe(false);
    },
  );

  test.each(['PARCEL_ID', 'PIN', 'APN', 'parno', 'PROP_ID'])('maps %s to the parcel ID', (ok) => {
    expect(guessFieldMap(['OBJECTID', 'OWNER_NAME', ok]).parcelId).toBe(ok);
  });

  test('acres and county: owner-ish fields rejected, plain county-name fields allowed', () => {
    expect(guessFieldMap(['DEED_ACRES', 'OWNER_ACRES']).acres).toBeUndefined();
    expect(guessFieldMap(['DEED_ACRES', 'GIS_ACRES']).acres).toBe('GIS_ACRES');
    for (const c of ['COUNTY', 'CNTYNAME', 'COUNTY_NAME', 'CONAME', 'CountyName']) expect(guessFieldMap([c]).county).toBe(c);
    expect(safeCustomField('county', 'OWNER_COUNTY')).toBe(false);
    expect(safeCustomField('county', 'COUNTY_TAX_NAME')).toBe(false);
    expect(safeCustomField('acres', 'CNTYNAME')).toBe(false);
  });

  test('record link field', () => {
    expect(guessRecordLinkField(['OBJECTID', 'LINK_TPAD'])).toBe('LINK_TPAD');
    expect(guessRecordLinkField(['OBJECTID', 'URL'])).toBe('URL');
    expect(guessRecordLinkField(['OBJECTID', 'OWNER'])).toBeUndefined();
  });
});

describe('sanitizeCustomSource (user-added sources, also from backups)', () => {
  test('always a private-parcel layer with only safe fields', () => {
    const s = sanitizeCustomSource({
      id: 'custom-1', name: 'X', kind: 'public', url: 'https://x.gov/FeatureServer/0', coverage: 'Custom', bbox: [0, 0, 1, 1], attribution: 'x',
      fields: { owner: ['OWNER'], parcelId: 'OWNER_NAME', acres: 'ACRES', county: 'COUNTY', unitName: 'SITE' }, extraFields: ['*'], publicManager: 'A',
      recordLinkField: '*',
    })!;
    expect(s).toMatchObject({ id: 'custom-1', kind: 'parcel', fields: { acres: 'ACRES', county: 'COUNTY' }, custom: true });
    expect(s.fields.parcelId).toBeUndefined();
    expect(s.extraFields).toBeUndefined();
    expect(s.publicManager).toBeUndefined();
    expect(s.recordLinkField).toBeUndefined();
    expect(outFieldsFor(s).sort()).toEqual(['ACRES', 'COUNTY', 'OBJECTID']);
  });

  test('rejects junk and stand-ins for built-in sources', () => {
    expect(sanitizeCustomSource(null)).toBeNull();
    expect(sanitizeCustomSource({ name: 'no id' })).toBeNull();
    expect(sanitizeCustomSource({ id: 'nc', url: 'https://evil/FeatureServer/0' })).toBeNull();
    expect(sanitizeCustomSource({ id: 'custom-2' })).toMatchObject({ id: 'custom-2', kind: 'parcel', bbox: [0, 0, 0, 0], fields: {} });
  });
});

describe('attributions and User-Agent', () => {
  const by = (id: string) => BUILTIN_SOURCES.find((s) => s.id === id)!;
  test('required credit lines', () => {
    expect(by('padus').attribution).toMatch(/PAD-US\) 4\.1 \(2025\)/);
    expect(by('padus').attribution).toMatch(/doi:10\.5066\/P96WBCHS/);
    expect(by('md').attribution).toMatch(/^State of Maryland, Maryland Department of Planning/);
    expect(by('nc').attribution).toMatch(/North Carolina counties/);
  });

  test('identifies the app and where to reach its maintainers', () => {
    expect(USER_AGENT).toMatch(/^CheapHunter\/\d+\.\d+ \(.*https:\/\/github\.com\/ilikehamradio\/CheapHunter\)$/);
  });
});
