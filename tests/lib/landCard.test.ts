/** The land card's actions: where they start and what the land is called (never who owns it). Demo land only. */
import { landBbox, landName, landPoint } from '../../src/lib/landCard';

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
