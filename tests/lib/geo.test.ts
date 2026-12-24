import {
  bboxArea, bboxOfGeometry, circlePolygon, bearingDeg, cardinalToDeg, countTiles, DATA_TILE_Z, degToCardinal, destination, distanceM,
  formatArea, formatCoord, formatDistance, formatYards, geometryAcres, latToTileY, lonToTileX, parseCoordinates,
  pointInGeometry, polygonAreaM2, tilesForBbox, tileToBbox,
} from '../../src/lib/geo';

const near = (a: number, b: number, tol: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol);
/** Smallest angle between two bearings, so 359.9999° and 0° count as equal. */
const nearDeg = (a: number, b: number, tol: number) => expect(Math.abs(((a - b + 540) % 360) - 180)).toBeLessThanOrEqual(tol);

describe('tile math', () => {
  test('world tile at z0 and quadrants at z1', () => {
    expect(lonToTileX(-180, 0)).toBe(0);
    expect(latToTileY(0, 0)).toBe(0);
    expect(lonToTileX(-1, 1)).toBe(0);
    expect(lonToTileX(1, 1)).toBe(1);
    expect(latToTileY(10, 1)).toBe(0);
    expect(latToTileY(-10, 1)).toBe(1);
  });

  test('known z13 tile for a rural Illinois point', () => {
    // 40.07N, 89.26W (rural central Illinois); expected values from the reference slippy-map formula
    expect(lonToTileX(-89.26, 13)).toBe(2064);
    expect(latToTileY(40.07, 13)).toBe(3099);
  });

  test.each([
    [-89.26, 40.07],
    [-79.6, 35.6],
    [-111.1, 45.7],
    [-98.9, 30.3],
  ])('tileToBbox contains the point it came from (%f, %f)', (lon, lat) => {
    for (const z of [6, 10, 13, 16]) {
      const b = tileToBbox(lonToTileX(lon, z), latToTileY(lat, z), z);
      expect(lon).toBeGreaterThanOrEqual(b[0]);
      expect(lon).toBeLessThan(b[2]);
      expect(lat).toBeGreaterThan(b[1]);
      expect(lat).toBeLessThanOrEqual(b[3]);
    }
  });

  test('tilesForBbox covers a bbox with no gaps and matches countTiles', () => {
    const b: [number, number, number, number] = [-89.9, 39.8, -89.6, 40.0];
    let total = 0;
    for (let z = 6; z <= 14; z++) {
      const tiles = tilesForBbox(b, z);
      const xs = new Set(tiles.map((t) => t.x));
      const ys = new Set(tiles.map((t) => t.y));
      expect(tiles.length).toBe(xs.size * ys.size); // full rectangle
      expect(tiles.every((t) => t.z === z)).toBe(true);
      total += tiles.length;
    }
    expect(countTiles(b, 6, 14)).toBe(total);
  });

  test('a point bbox yields exactly one data tile', () => {
    expect(tilesForBbox([-89.26, 40.07, -89.26, 40.07], DATA_TILE_Z)).toHaveLength(1);
  });

  test('latitudes beyond Web Mercator limits are clamped, not NaN', () => {
    const tiles = tilesForBbox([-10, -89.9, 10, 89.9], 2);
    expect(tiles.length).toBeGreaterThan(0);
    expect(tiles.every((t) => Number.isFinite(t.y))).toBe(true);
  });
});

describe('distance, bearing, destination', () => {
  test('one degree of latitude is ~111.2 km', () => {
    near(distanceM([0, 0], [0, 1]), 111195, 50);
  });

  test('Nashville to Knoxville is ~250 km', () => {
    near(distanceM([-86.7816, 36.1627], [-83.9207, 35.9606]) / 1000, 258, 5);
  });

  test('distance is symmetric and zero for identical points', () => {
    const a: [number, number] = [-89.26, 40.07];
    const b: [number, number] = [-89.5, 40.2];
    expect(distanceM(a, b)).toBeCloseTo(distanceM(b, a), 6);
    expect(distanceM(a, a)).toBe(0);
  });

  test.each([
    [[0, 1], 0],
    [[1, 0], 90],
    [[0, -1], 180],
    [[-1, 0], 270],
  ])('cardinal bearings from the origin to %j = %d°', (to, deg) => {
    nearDeg(bearingDeg([0, 0], to as [number, number]), deg, 0.01);
  });

  test('destination is the inverse of distance + bearing', () => {
    const start: [number, number] = [-89.26, 40.07];
    for (const brg of [0, 45, 133, 270, 359]) {
      const end = destination(start, 400, brg);
      near(distanceM(start, end), 400, 0.5);
      nearDeg(bearingDeg(start, end), brg, 0.5);
    }
  });

  test('destination wraps across the antimeridian', () => {
    const end = destination([179.9999, 0], 1000, 90);
    expect(end[0]).toBeLessThan(-179);
  });
});

describe('areas', () => {
  // ~1 km square at the equator
  const d = 1000 / 111320;
  const square: [number, number][] = [[0, 0], [d, 0], [d, d], [0, d]];

  test('polygonAreaM2 of a 1 km square ≈ 1,000,000 m²', () => {
    near(polygonAreaM2(square), 1e6, 1e4);
  });

  test('ring orientation does not change the area', () => {
    expect(polygonAreaM2([...square].reverse())).toBeCloseTo(polygonAreaM2(square), 3);
  });

  test('degenerate rings have zero area', () => {
    expect(polygonAreaM2([])).toBe(0);
    expect(polygonAreaM2([[0, 0], [1, 1]])).toBe(0);
  });

  test('geometryAcres subtracts holes and sums multipolygons', () => {
    const outer = [...square, square[0]];
    const h = d / 2;
    const hole: [number, number][] = [[0, 0], [h, 0], [h, h], [0, h], [0, 0]];
    const full = geometryAcres({ type: 'Polygon', coordinates: [outer] });
    near(full, 247.1, 3); // 1 km² ≈ 247.1 acres
    near(geometryAcres({ type: 'Polygon', coordinates: [outer, hole] }), full * 0.75, 2);
    near(geometryAcres({ type: 'MultiPolygon', coordinates: [[outer], [outer]] }), full * 2, 1);
    expect(geometryAcres({ type: 'Point', coordinates: [0, 0] })).toBe(0);
  });

  test('bboxArea of a 0.1° box at 40° N is ~95 km²', () => {
    near(bboxArea([-89.8, 39.9, -89.7, 40.0]), 94.8, 1); // spherical: R² · Δλ · (sin 40° − sin 39.9°) ≈ 94.8;
  });

  test('bboxOfGeometry handles nested multipolygons and collections', () => {
    expect(
      bboxOfGeometry({ type: 'MultiPolygon', coordinates: [[[[1, 2], [3, 4], [5, 0], [1, 2]]], [[[-1, 9], [0, 9], [0, 8], [-1, 9]]]] }),
    ).toEqual([-1, 0, 5, 9]);
    expect(
      bboxOfGeometry({ type: 'GeometryCollection', geometries: [{ type: 'Point', coordinates: [2, 3] }, { type: 'LineString', coordinates: [[-2, -3], [0, 0]] }] }),
    ).toEqual([-2, -3, 2, 3]);
  });
});

describe('pointInGeometry', () => {
  const outer = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
  const hole = [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]];
  const poly: GeoJSON.Polygon = { type: 'Polygon', coordinates: [outer, hole] };

  test('inside, outside, and inside a hole', () => {
    expect(pointInGeometry([1, 1], poly)).toBe(true);
    expect(pointInGeometry([11, 1], poly)).toBe(false);
    expect(pointInGeometry([5, 5], poly)).toBe(false);
  });

  test('multipolygons match any part', () => {
    const mp: GeoJSON.MultiPolygon = { type: 'MultiPolygon', coordinates: [[outer], [[[20, 20], [30, 20], [30, 30], [20, 30], [20, 20]]]] };
    expect(pointInGeometry([25, 25], mp)).toBe(true);
    expect(pointInGeometry([15, 15], mp)).toBe(false);
  });

  test('non-polygon geometries never contain a point', () => {
    expect(pointInGeometry([0, 0], { type: 'Point', coordinates: [0, 0] })).toBe(false);
  });
});

describe('formatting', () => {
  test('decimal degrees', () => {
    expect(formatCoord(-89.26, 40.07, 'dd')).toBe('40.07000, -89.26000');
  });

  test('degrees minutes seconds with hemispheres', () => {
    expect(formatCoord(-110.9, 43.5, 'dms')).toBe(`43°30'0.0"N 110°54'0.0"W`);
    expect(formatCoord(151.2093, -33.8688, 'dms')).toMatch(/S 151°12'/);
    // rounding never shows 60 seconds or 60 minutes
    expect(formatCoord(-108.45, 33.3, 'dms')).toBe(`33°18'0.0"N 108°27'0.0"W`);
    expect(formatCoord(-108.99999999, 33.99999999, 'dms')).toBe(`34°0'0.0"N 109°0'0.0"W`);
  });

  test('MGRS is grouped and 5-digit precise', () => {
    expect(formatCoord(-110.9, 43.5, 'mgrs')).toBe('12T WP 08084 16346');
  });

  test('MGRS falls back to decimal near the poles (outside MGRS)', () => {
    expect(formatCoord(0, 89.9, 'mgrs')).toBe('89.90000, 0.00000');
  });

  test.each([
    [100, 'imperial', '328 ft'],
    [1609.344, 'imperial', '1.00 mi'],
    [250, 'metric', '250 m'],
    [2500, 'metric', '2.50 km'],
  ])('formatDistance(%d, %s) = %s', (m, u, out) => {
    expect(formatDistance(m, u as 'imperial' | 'metric')).toBe(out);
  });

  test('formatYards and formatArea', () => {
    expect(formatYards(91.44)).toBe('100 yd');
    expect(formatArea(4046.8564224, 'imperial')).toBe('1.00 ac');
    expect(formatArea(20000, 'metric')).toBe('2.00 ha');
    expect(formatArea(5e6, 'metric')).toBe('5.00 km²');
  });
});

describe('parseCoordinates', () => {
  test.each([
    ['40.0700,-89.2600', [-89.26, 40.07]],
    ['40.07, -89.26', [-89.26, 40.07]],
    ['  40.07   -89.26 ', [-89.26, 40.07]],
    [`43°30'0"N 110°54'0"W`, [-110.9, 43.5]],
    [`110°54'0"W 43°30'0"N`, [-110.9, 43.5]],
    [`33 52 7.7 S 151 12 33.5 E`, [151.20930555555555, -33.86880555555556]],
  ])('parses %s', (text, expected) => {
    const r = parseCoordinates(text)!;
    expect(r[0]).toBeCloseTo(expected[0], 5);
    expect(r[1]).toBeCloseTo(expected[1], 5);
  });

  test.each(['', 'Springfield IL', '95, 10', '10, 200', '1.2.3, 4', 'DOE JANE'])('rejects %p', (text) => {
    expect(parseCoordinates(text)).toBeNull();
  });
});

describe('cardinals', () => {
  test('round-trips all 16 points', () => {
    for (const c of ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW']) {
      expect(degToCardinal(cardinalToDeg(c)!)).toBe(c);
    }
  });

  test('is case/space tolerant, rejects junk, and wraps degrees', () => {
    expect(cardinalToDeg(' sw ')).toBe(225);
    expect(cardinalToDeg('Calm')).toBeNull();
    expect(degToCardinal(359)).toBe('N');
    expect(degToCardinal(-90)).toBe('W');
    expect(degToCardinal(720 + 45)).toBe('NE');
  });
});

describe('circlePolygon (GPS accuracy circle)', () => {
  test('is a closed ring whose points are all the given radius from the center', () => {
    const c: [number, number] = [-89.86, 39.93];
    const g = circlePolygon(c, 25);
    const ring = g.coordinates[0] as [number, number][];
    expect(g.type).toBe('Polygon');
    expect(ring).toHaveLength(49);
    expect(ring[48]).toEqual(ring[0]);
    for (const p of ring) near(distanceM(c, p), 25, 0.01);
  });

  test('contains its center and encloses ~πr² area', () => {
    const c: [number, number] = [-89.86, 39.93];
    const g = circlePolygon(c, 100, 96);
    expect(pointInGeometry(c, g)).toBe(true);
    near(polygonAreaM2(g.coordinates[0] as [number, number][]), Math.PI * 100 * 100, 100);
  });
});

test('acres read like a hunter writes them: commas, no trailing decimals on big tracts', async () => {
  const { formatAcres, formatArea } = await import('../../src/lib/geo');
  expect(formatAcres(2659003.0, true)).toBe('2,659,003 acres');
  expect(formatAcres(45.25)).toBe('45.3 ac');
  expect(formatAcres(3.456)).toBe('3.46 ac');
  expect(formatArea(4046.8564224 * 1234.4, 'imperial')).toBe('1,234 ac');
});
