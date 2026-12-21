import { polygonAreaM2 } from '../../src/lib/geo';
import { publicShade, resetShadeCache } from '../../src/lib/landShade';

const sq = (x: number, y: number, d: number): GeoJSON.Polygon => ({ type: 'Polygon', coordinates: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]] });
const ringArea = (r: GeoJSON.Position[]) => polygonAreaM2(r.slice(0, -1) as [number, number][]);
/** Outer rings minus holes. */
const areaOf = (f: GeoJSON.Feature) =>
  (f.geometry as GeoJSON.MultiPolygon).coordinates.reduce((a, p) => a + ringArea(p[0]) - p.slice(1).reduce((h, r) => h + ringArea(r), 0), 0);

beforeEach(resetShadeCache);

test('overlapping records of the same type become one area (no stacked shading)', () => {
  // PAD-US WMA and the state layer's copy of (nearly) the same land
  const out = publicShade([
    { key: 'padus:1', cls: 'state', geometry: sq(0, 0, 0.01) },
    { key: 'twra:1', cls: 'state', geometry: sq(0.002, 0, 0.01) },
  ]);
  expect(out).toHaveLength(1);
  expect(out[0].properties).toEqual({ kind: 'public-shade', cls: 'state' });
  const union = areaOf(out[0]);
  const one = polygonAreaM2(sq(0, 0, 0.01).coordinates[0].slice(0, -1) as [number, number][]);
  expect(union).toBeGreaterThan(one * 1.15); // 0.012 wide, not 0.02
  expect(union).toBeLessThan(one * 1.25);
});

test('a smaller type inside a bigger one keeps its color and is cut out of the bigger one', () => {
  const out = publicShade([
    { key: 'wma', cls: 'state', geometry: sq(0, 0, 0.02) },
    { key: 'river', cls: 'nps', geometry: sq(0.005, 0.005, 0.005) },
  ]);
  const byCls = Object.fromEntries(out.map((f) => [f.properties!.cls, areaOf(f)]));
  const wma = polygonAreaM2(sq(0, 0, 0.02).coordinates[0].slice(0, -1) as [number, number][]);
  const river = polygonAreaM2(sq(0.005, 0.005, 0.005).coordinates[0].slice(0, -1) as [number, number][]);
  expect(byCls.nps).toBeCloseTo(river, -2);
  // the WMA's shading has a hole where the river corridor is: shaded once in total
  expect(byCls.state + byCls.nps).toBeCloseTo(wma, -2);
});

test('a single record is drawn as is', () => {
  const g = sq(0, 0, 0.01);
  expect(publicShade([{ key: 'a', cls: 'blm', geometry: g }])).toEqual([{ type: 'Feature', geometry: g, properties: { kind: 'public-shade', cls: 'blm' } }]);
});
