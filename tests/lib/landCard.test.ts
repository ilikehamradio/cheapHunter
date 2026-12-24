/** The land card's actions: where they start and what the land is called (never who owns it). Demo land only. */
import { aroundBbox, isLandChoice, landBbox, landChoice, landChoices, landName, landPoint } from '../../src/lib/landCard';

const square = JSON.stringify({ type: 'Polygon', coordinates: [[[-84.9, 36.0], [-84.8, 36.0], [-84.8, 36.1], [-84.9, 36.1], [-84.9, 36.0]]] });
const f = { geom: square, minx: -84.9, miny: 36.0, maxx: -84.8, maxy: 36.1 };

describe('landPoint', () => {
  test('the tapped point first', () => {
    expect(landPoint(f, [-84.85, 36.05], [-80, 30])).toEqual([-84.85, 36.05]);
  });
  test('no tap (opened from a list or a search): the map center on the land, else the middle of its bounds', () => {
    expect(landPoint(f, null, [-84.82, 36.02])).toEqual([-84.82, 36.02]);
    const [lon, lat] = landPoint(f, null, [-80, 30]);
    expect(lon).toBeCloseTo(-84.85);
    expect(lat).toBeCloseTo(36.05);
    expect(landPoint({ ...f, geom: 'not json' }, undefined, [-84.82, 36.02])[0]).toBeCloseTo(-84.85);
  });
});

describe('landName', () => {
  test('public land: its unit name, else the managing agency', () => {
    expect(landName({ kind: 'public', unit_name: 'Catoosa WMA', owner: 'State Fish & Wildlife', parcel_no: null })).toBe('Catoosa WMA');
    expect(landName({ kind: 'public', unit_name: null, owner: 'State Fish & Wildlife', parcel_no: null })).toBe('State Fish & Wildlife');
  });
  test('a tax parcel: its ID or "Property lines", never the owner field', () => {
    expect(landName({ kind: 'parcel', unit_name: null, owner: 'A PRIVATE OWNER', parcel_no: '042 017.00' })).toBe('Parcel 042 017.00');
    expect(landName({ kind: 'parcel', unit_name: null, owner: 'A PRIVATE OWNER', parcel_no: null })).toBe('Property lines');
  });
});

test('landBbox', () => {
  expect(landBbox(f)).toEqual([-84.9, 36.0, -84.8, 36.1]);
});

describe('the "Which one?" chooser rows (never owner data, CLAUDE.md rule 1)', () => {
  const parcel = {
    key: 'tn:1', kind: 'parcel' as const, owner: 'A PRIVATE OWNER', owner2: 'ANOTHER OWNER', mail: '1 MAILING RD', site: '2 SITE LN',
    value: 99000, legal: 'LOT 9 BLOCK 2', unit_name: 'NOT A PUBLIC NAME', parcel_no: '042 017.00', cls: 'private', acres: 12.4,
  };
  const pub = { key: 'padus:7', kind: 'public' as const, owner: 'State Fish & Wildlife', unit_name: 'Catoosa WMA', parcel_no: null, cls: 'state', acres: 59000 };
  test('a parcel row: "Parcel <ID>", "Tax parcel" and acres; no owner, address, value or legal field anywhere', () => {
    const c = landChoice(parcel, [-84.86, 36.08]);
    expect(c).toMatchObject({ land: true, key: 'tn:1', name: 'Parcel 042 017.00', at: [-84.86, 36.08] });
    expect(c.kind).toMatch(/^Tax parcel · 12\.4 ac/);
    const all = JSON.stringify(c);
    for (const bad of ['PRIVATE OWNER', 'ANOTHER OWNER', 'MAILING', 'SITE LN', '99000', 'LOT 9', 'NOT A PUBLIC NAME']) expect(all).not.toContain(bad);
    expect(Object.keys(c).sort()).toEqual(['at', 'color', 'key', 'kind', 'land', 'name']);
    expect(landChoice({ ...parcel, parcel_no: null }, [0, 0]).name).toBe('Property lines');
  });
  test('a public row: its unit name and kind', () => {
    expect(landChoice(pub, [0, 0])).toMatchObject({ name: 'Catoosa WMA', kind: expect.stringMatching(/ac$/) });
  });
  test('parcels first, then public land, smallest first; duplicate keys (tile edges) once', () => {
    const big = { ...pub, key: 'padus:8', unit_name: 'Big forest', acres: 900000 };
    expect(landChoices([big, pub, parcel, pub], [0, 0]).map((c) => c.key)).toEqual(['tn:1', 'padus:7', 'padus:8']);
  });
  test('isLandChoice tells land rows from spots', () => {
    expect(isLandChoice(landChoice(pub, [0, 0]))).toBe(true);
    expect(isLandChoice({ id: 'wp1', name: 'Stand' })).toBe(false);
  });
});

test('aroundBbox: about km each way', () => {
  const [w, s, e, n] = aroundBbox([-84.85, 36.05], 1.5);
  expect(n - s).toBeCloseTo(3 / 111.32);
  expect(e - w).toBeGreaterThan(n - s); // wider in degrees away from the equator
  expect((w + e) / 2).toBeCloseTo(-84.85);
});
