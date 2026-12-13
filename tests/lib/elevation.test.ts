import { kvGet } from '../../src/lib/db';
import {
  decodeGrid,
  ensureNavGrid,
  fetchGrid,
  gridSize,
  hasCoverage,
  lineProfile,
  resetElevationCache,
  slopeSpeedFactor,
  terrainStats,
  terrainTimeS,
  type GridMeta,
  type Profile,
} from '../../src/lib/elevation';
import { navState, TRAVEL_MODES, type NavTarget } from '../../src/lib/navigation';
import { downloadBody, downloads, failDownload, files } from '../helpers/fakeFiles';

/** Terrain for tests: a hill rising 1 m per ~11 m north (≈9 % grade) from 300 m at lat 35.9. */
const ground = (lon: number, lat: number) => 300 + (lat - 35.9) * 10000;

/** Serve 3DEP-style grids: float32 LE rows from the north-west corner, then a 1-bit mask. */
function serveGrids(at = ground) {
  downloadBody.fn = (url) => {
    const q = new URL(url).searchParams;
    const [w0, s0, e0, n0] = q.get('bbox')!.split(',').map(Number);
    const [w, h] = q.get('size')!.split(',').map(Number);
    const buf = new ArrayBuffer(w * h * 4 + Math.ceil((w * h) / 8));
    const v = new DataView(buf);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const lon = w0 + ((x + 0.5) / w) * (e0 - w0);
        const lat = n0 - ((y + 0.5) / h) * (n0 - s0);
        v.setFloat32((y * w + x) * 4, at(lon, lat), true);
      }
    return new Uint8Array(buf);
  };
}

beforeEach(() => resetElevationCache());

describe('grids', () => {
  test('size is ~1 arc-second per pixel, capped', () => {
    expect(gridSize([-85.4, 35.9, -85.34, 35.94])).toEqual({ w: 216, h: 144 });
    expect(gridSize([-90, 30, -80, 40])).toEqual({ w: 1024, h: 1024 });
  });

  test('decode reads float32 LE and turns NoData into NaN', () => {
    const buf = new ArrayBuffer(4 * 4 + 1);
    const v = new DataView(buf);
    [101.5, -3.4e38, 250, 9999].forEach((x, i) => v.setFloat32(i * 4, x, true));
    const d = decodeGrid(buf, 2, 2);
    expect(d[0]).toBeCloseTo(101.5);
    expect(d[1]).toBeNaN();
    expect(d[2]).toBe(250);
    expect(d[3]).toBeNaN();
    expect(() => decodeGrid(new ArrayBuffer(8), 2, 2)).toThrow(/incomplete/);
  });

  test('fetch stores the grid and an index; profile samples it bilinearly', async () => {
    serveGrids();
    await fetchGrid('area-1', [-85.4, 35.9, -85.34, 35.94]);
    expect(downloads[0]).toMatch(/3DEPElevation\/ImageServer\/exportImage\?bbox=-85.4,35.9,-85.34,35.94&bboxSR=4326&imageSR=4326&size=216,144&format=bip&pixelType=F32/);
    expect(files.has('elev/area-1.f32')).toBe(true);
    expect((await kvGet<GridMeta[]>('elevGrids'))!.value.map((g) => g.id)).toEqual(['area-1']);

    expect(await hasCoverage([-85.37, 35.91], [-85.36, 35.93])).toBe(true);
    expect(await hasCoverage([-85.37, 35.91], [-85.2, 35.93])).toBe(false);

    resetElevationCache(); // reload from "disk"
    const p = await lineProfile([-85.37, 35.91], [-85.37, 35.93]);
    expect(p.elev[0]).toBeCloseTo(400, 0);
    expect(p.elev.at(-1)).toBeCloseTo(600, 0);
    expect(p.dist.at(-1)).toBeCloseTo(2224, -1);
  });

  test('outside every grid there is no elevation', async () => {
    const p = await lineProfile([-100, 40], [-100, 40.01]);
    expect(p.elev.every((e) => e === null)).toBe(true);
    expect(terrainStats(p)).toBeNull();
  });

  test('navigation grids: fetched once when needed, oldest pruned', async () => {
    serveGrids();
    expect(await ensureNavGrid([-85.37, 35.91], [-85.36, 35.92])).toBe(true);
    expect(downloads).toHaveLength(1);
    expect(await ensureNavGrid([-85.37, 35.91], [-85.365, 35.915])).toBe(true); // already covered
    expect(downloads).toHaveLength(1);

    for (let i = 0; i < 13; i++) await ensureNavGrid([-80 - i, 35], [-80 - i, 35.01]);
    const ids = (await kvGet<GridMeta[]>('elevGrids'))!.value.map((g) => g.id);
    expect(ids.filter((id) => id.startsWith('nav-'))).toHaveLength(12);
    expect([...files.keys()].filter((k) => k.startsWith('elev/'))).toHaveLength(12);
  });

  test('no signal: navigation grid reports unavailable instead of throwing', async () => {
    failDownload.match = /3DEP/;
    expect(await ensureNavGrid([-85.37, 35.91], [-85.36, 35.92])).toBe(false);
  });
});

describe('terrain stats', () => {
  const prof = (elev: (number | null)[], step = 30): Profile => ({ dist: elev.map((_, i) => i * step), elev });

  test('climb, descent, steepest grade and ends', () => {
    const t = terrainStats(prof([100, 110, 120, 130, 125, 120, 115, 115]))!;
    expect(t.climb).toBe(30);
    expect(t.descent).toBe(15);
    expect(t.startElev).toBe(100);
    expect(t.endElev).toBe(115);
    expect(t.maxGrade).toBeCloseTo(30 / 90, 2); // 30 m up over 90 m
  });

  test('mostly-missing data is not trusted', () => {
    expect(terrainStats(prof([100, null, null, null, 120]))).toBeNull();
  });
});

describe('terrain-aware ETA', () => {
  test("Tobler: fastest on a slight downhill, much slower up steep ground; trucks don't care", () => {
    expect(slopeSpeedFactor(0, 'walk')).toBeCloseTo(1);
    expect(slopeSpeedFactor(-0.05, 'walk')).toBeGreaterThan(1);
    expect(slopeSpeedFactor(0.3, 'walk')).toBeLessThan(0.4);
    expect(slopeSpeedFactor(-0.3, 'walk')).toBeLessThan(slopeSpeedFactor(-0.1, 'walk'));
    expect(slopeSpeedFactor(0.3, 'utv')).toBeGreaterThan(slopeSpeedFactor(0.3, 'walk'));
    expect(slopeSpeedFactor(0.3, 'truck')).toBe(1);
  });

  test('flat profile = flat speed; a climb takes longer', () => {
    const flat: Profile = { dist: [0, 500, 1000], elev: [200, 200, 200] };
    const up: Profile = { dist: [0, 500, 1000], elev: [200, 300, 400] };
    expect(terrainTimeS(flat, 1.2, 'walk')).toBeCloseTo(1000 / 1.2, 0);
    expect(terrainTimeS(up, 1.2, 'walk')).toBeGreaterThan(terrainTimeS(flat, 1.2, 'walk') * 1.5);
  });

  test('navState uses terrain when the profile matches the line, flat speed otherwise', async () => {
    serveGrids();
    const me: [number, number] = [-85.37, 35.91];
    const target: NavTarget = { id: 'w', name: 'Stand', coord: [-85.37, 35.92], mode: 'walk' };
    await ensureNavGrid(me, target.coord);
    const p = await lineProfile(me, target.coord);

    const flat = navState(me, target, null);
    const hilly = navState(me, target, null, p);
    expect(flat.terrainEta).toBe(false);
    expect(flat.etaMin).toBeCloseTo(flat.distanceM / TRAVEL_MODES.walk.speedMps / 60, 5);
    expect(hilly.terrainEta).toBe(true);
    expect(hilly.etaMin).toBeGreaterThan(flat.etaMin); // ~9 % climb all the way

    // a stale profile from somewhere else is ignored
    const stale = navState([-85.37, 35.95], target, null, p);
    expect(stale.terrainEta).toBe(false);
  });
});
