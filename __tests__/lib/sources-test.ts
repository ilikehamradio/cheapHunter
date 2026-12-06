import { bboxIntersects, BUILTIN_SOURCES, guessFieldMap, outFieldsFor, type DataSource } from '../../src/lib/sources';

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
      expect(s.fields.owner.length).toBeGreaterThan(0);
      expect(s.coverage).toMatch(/^[A-Z]{2}$/);
    }
    if (s.recordLinkField) expect(s.extraFields).toContain(s.recordLinkField);
  });

  test('every state parcel bbox sits inside the continental US', () => {
    for (const s of BUILTIN_SOURCES.filter((x) => x.kind === 'parcel')) {
      expect(bboxIntersects(s.bbox, [-125, 24, -66, 50])).toBe(true);
    }
  });
});

describe('outFieldsFor', () => {
  test('collects every mapped field once, plus extras', () => {
    const nc = BUILTIN_SOURCES.find((s) => s.id === 'nc')!;
    const f = outFieldsFor(nc);
    expect(new Set(f).size).toBe(f.length);
    expect(f).toEqual(expect.arrayContaining(['ownname', 'ownname2', 'mailadd', 'mzip', 'gisacres', 'parno', 'saledatetx']));
  });

  test('handles a minimal custom source', () => {
    const s = { fields: { owner: ['OWNER'] } } as unknown as DataSource;
    expect(outFieldsFor(s)).toEqual(['OWNER']);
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
  test('NC OneMap schema', () => {
    const m = guessFieldMap(['objectid', 'parno', 'ownname', 'ownname2', 'mailadd', 'mcity', 'mstate', 'mzip', 'siteadd', 'gisacres', 'parval', 'cntyname', 'legdecfull']);
    expect(m.owner).toEqual(['ownname']);
    expect(m.owner2).toEqual(['ownname2']);
    expect(m.mail).toEqual(['mailadd', 'mcity', 'mstate', 'mzip']);
    expect(m.acres).toBe('gisacres');
    expect(m.parcelId).toBe('parno');
    expect(m.county).toBe('cntyname');
    expect(m.value).toBe('parval');
    expect(m.legal).toBe('legdecfull');
  });

  test('typical county CAMA schema (upper case)', () => {
    const m = guessFieldMap(['OBJECTID', 'PIN', 'OWNER_NAME', 'OWNER_ADDR', 'OWNER_CITY', 'OWNER_STATE', 'OWNER_ZIP', 'SITUS_ADDR', 'CALC_ACRES', 'TOTAL_VALUE']);
    expect(m.owner).toEqual(['OWNER_NAME']);
    expect(m.mail).toEqual(['OWNER_ADDR', 'OWNER_CITY', 'OWNER_STATE', 'OWNER_ZIP']);
    expect(m.site).toEqual(['SITUS_ADDR']);
    expect(m.parcelId).toBe('PIN');
    expect(m.acres).toBe('CALC_ACRES');
    expect(m.value).toBe('TOTAL_VALUE');
  });

  test('Tennessee statewide schema', () => {
    const m = guessFieldMap(['OBJECTID', 'COUNTY_ID', 'PARCELID', 'ADDRESS', 'DEEDAC', 'OWNER', 'OWNER2', 'COUNTY_NAME']);
    expect(m.owner).toEqual(['OWNER']);
    expect(m.owner2).toEqual(['OWNER2']);
    expect(m.parcelId).toBe('PARCELID');
    expect(m.county).toBe('COUNTY_NAME');
  });

  test('a layer with no owner field yields an empty owner list (caller rejects it)', () => {
    expect(guessFieldMap(['OBJECTID', 'ZONING', 'Shape__Area']).owner).toEqual([]);
  });
});
