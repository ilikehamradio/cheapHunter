import type { FeatureRow } from '../../src/lib/db';
import { interiorPoints, landAtPoint, loadParcelLand, parcelLand, publicLandName, PUBLIC_LAND, TAX_PARCEL } from '../../src/lib/parcelLand';

const square = (x: number, y: number, d: number) => JSON.stringify({ type: 'Polygon', coordinates: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]] });
const feat = (over: Partial<FeatureRow>): FeatureRow => ({
  key: 'tn:1', kind: 'parcel', source_id: 'tn', owner: null, owner2: null, mail: null, site: null, acres: 10, parcel_no: 'DEMO-1',
  county: 'Exampleton', value: null, legal: null, cls: 'private', access: null, unit_name: null, attrs: null,
  geom: square(0.2, 0.2, 0.5), minx: 0.2, miny: 0.2, maxx: 0.7, maxy: 0.7, updated: 0, ...over,
});
const parcel = feat({});
const padus = feat({ key: 'padus:1', kind: 'public', source_id: 'padus', cls: 'state', owner: 'State Fish & Wildlife', unit_name: 'Example WMA', acres: 900, geom: square(0, 0, 1), minx: 0, miny: 0, maxx: 1, maxy: 1 });
const twra = feat({ key: 'twra:1', kind: 'public', source_id: 'twra', cls: 'state', owner: 'Tennessee Wildlife Resources Agency', unit_name: 'Example WMA - North', acres: 500, geom: square(0.1, 0.1, 0.8), minx: 0.1, miny: 0.1, maxx: 0.9, maxy: 0.9 });

describe('parcelLand', () => {
  test('covered by PAD-US: Public land, named with its manager', () => {
    const l = parcelLand(parcel, [padus]);
    expect(l.kicker).toBe(PUBLIC_LAND);
    expect(l.name).toBe('Example WMA (State Fish & Wildlife)');
  });

  test('covered by TWRA inside PAD-US: the smaller, more specific record wins', () => {
    expect(parcelLand(parcel, [padus, twra]).public?.key).toBe('twra:1');
  });

  test('no public land, partial cover, unreadable data or no data: Tax parcel', () => {
    expect(parcelLand(parcel, []).kicker).toBe(TAX_PARCEL);
    expect(parcelLand(parcel, null).kicker).toBe(TAX_PARCEL);
    expect(parcelLand(parcel, undefined).kicker).toBe(TAX_PARCEL);
    expect(parcelLand(parcel, [feat({ ...padus, geom: square(0, 0, 0.45) })]).kicker).toBe(TAX_PARCEL);
    expect(parcelLand(parcel, [feat({ ...padus, geom: 'not json' })]).kicker).toBe(TAX_PARCEL);
    expect(parcelLand(feat({ geom: '{}' }), [padus]).kicker).toBe(TAX_PARCEL);
  });

  test('only public-land records count, never another parcel', () => {
    expect(parcelLand(parcel, [feat({ key: 'tn:2', geom: square(0, 0, 1) })]).kicker).toBe(TAX_PARCEL);
  });

  test('loadParcelLand: a failing load is a Tax parcel', async () => {
    expect((await loadParcelLand(parcel, async () => [twra])).kicker).toBe(PUBLIC_LAND);
    expect((await loadParcelLand(parcel, async () => { throw new Error('offline'); })).kicker).toBe(TAX_PARCEL);
  });

  test('landAtPoint: public only when a public record contains the point', () => {
    expect(landAtPoint([0.5, 0.5], [parcel, twra]).kicker).toBe(PUBLIC_LAND);
    expect(landAtPoint([0.95, 0.95], [parcel, twra]).kicker).toBe(TAX_PARCEL);
    expect(landAtPoint([0.5, 0.5], null).kicker).toBe(TAX_PARCEL);
  });

  test('interiorPoints stay inside the shape; publicLandName handles missing parts', () => {
    const pts = interiorPoints(parcel);
    expect(pts.length).toBeGreaterThan(10);
    for (const [x, y] of pts) expect(x > 0.2 && x < 0.7 && y > 0.2 && y < 0.7).toBe(true);
    expect(publicLandName({ unit_name: null, owner: 'TWRA' })).toBe('TWRA');
    expect(publicLandName({ unit_name: 'Same', owner: 'Same' })).toBe('Same');
    expect(publicLandName({ unit_name: null, owner: null })).toBeNull();
  });
});
