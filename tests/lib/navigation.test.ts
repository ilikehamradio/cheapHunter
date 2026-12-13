import { destination } from '../../src/lib/geo';
import { externalMapUrl, formatEta, mapPlatform, navState, TRAVEL_MODES, turnHint, type NavTarget } from '../../src/lib/navigation';

const me: [number, number] = [-85.46, 35.93];
const target = (mode: NavTarget['mode'], distM: number, bearing: number): NavTarget => ({
  id: 'w1',
  name: 'Ridge stand',
  coord: destination(me, distM, bearing),
  mode,
});

describe('navState', () => {
  test('distance, compass bearing and cardinal to the target', () => {
    const s = navState(me, target('walk', 400, 47), null);
    expect(s.distanceM).toBeCloseTo(400, 0);
    expect(s.bearing).toBeCloseTo(47, 0);
    expect(s.cardinal).toBe('NE');
    expect(s.relative).toBeNull(); // no compass
    expect(s.arrived).toBe(false);
  });

  test('relative turn angle uses the phone heading, wrapped to -180..180', () => {
    expect(navState(me, target('walk', 300, 90), 80).relative).toBeCloseTo(10, 0); // slightly right
    expect(navState(me, target('walk', 300, 10), 350).relative).toBeCloseTo(20, 0); // across north
    expect(navState(me, target('walk', 300, 350), 10).relative).toBeCloseTo(-20, 0);
    expect(Math.abs(navState(me, target('walk', 300, 180), 0).relative!)).toBeCloseTo(180, 0);
  });

  test('ETA uses the travel mode speed', () => {
    const d = 1609; // ~1 mile
    expect(navState(me, target('walk', d, 0), null).etaMin).toBeCloseTo(d / 1.2 / 60, 1); // ~22 min
    expect(navState(me, target('utv', d, 0), null).etaMin).toBeLessThan(7);
    expect(navState(me, target('truck', d, 0), null).etaMin).toBeLessThan(3);
  });

  test('arrival radius grows with the vehicle', () => {
    expect(navState(me, target('walk', 10, 0), null).arrived).toBe(true);
    expect(navState(me, target('walk', 20, 0), null).arrived).toBe(false);
    expect(navState(me, target('utv', 20, 0), null).arrived).toBe(true);
    expect(navState(me, target('truck', 60, 0), null).arrived).toBe(true);
    expect(TRAVEL_MODES.walk.arriveM).toBeLessThan(TRAVEL_MODES.utv.arriveM);
    expect(TRAVEL_MODES.utv.arriveM).toBeLessThan(TRAVEL_MODES.truck.arriveM);
  });
});

describe('turnHint', () => {
  test.each([
    [null, null],
    [0, 'Ahead'],
    [-14, 'Ahead'],
    [30, 'Slight right'],
    [-40, 'Slight left'],
    [90, 'Turn right'],
    [-120, 'Turn left'],
    [170, 'Turn around'],
    [-180, 'Turn around'],
  ])('%p → %p', (rel, hint) => {
    expect(turnHint(rel as number | null)).toBe(hint);
  });
});

describe('formatEta', () => {
  test.each([
    [0.4, '<1 min'],
    [7.6, '8 min'],
    [59.4, '59 min'],
    [95, '1 h 35 min'],
  ])('%p min → %p', (min, out) => {
    expect(formatEta(min)).toBe(out);
  });
});

describe('externalMapUrl (default map app handoff)', () => {
  const coord: [number, number] = [-84.860123, 36.070456];

  test('Android uses a geo: link so the default map app (Waze, Organic Maps, …) opens', () => {
    expect(externalMapUrl(coord, 'Truck parking', 'truck', 'android')).toBe('geo:36.070456,-84.860123?q=36.070456,-84.860123(Truck%20parking)');
  });

  test('labels are encoded and parentheses stripped (they delimit the label)', () => {
    expect(externalMapUrl(coord, 'Gate (north) & road', 'utv', 'android')).toContain('(Gate%20north%20%26%20road)');
    expect(externalMapUrl(coord, '', 'truck', 'android')).toBe('geo:36.070456,-84.860123?q=36.070456,-84.860123');
  });

  test('iOS opens Apple Maps directions, walking or driving', () => {
    expect(externalMapUrl(coord, 'x', 'truck', 'ios')).toBe('https://maps.apple.com/?daddr=36.070456,-84.860123&dirflg=d');
    expect(externalMapUrl(coord, 'x', 'walk', 'ios')).toContain('dirflg=w');
  });
});

describe('map links in the web app (iPhone home screen)', () => {
  const coord: [number, number] = [-84.860123, 36.070456];
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

  test('an iPhone browser gets Apple Maps links (Safari cannot open geo:)', () => {
    expect(mapPlatform('web', iphone)).toBe('ios');
    expect(mapPlatform('web', 'Mozilla/5.0 (X11; Linux x86_64) Chrome/140')).toBe('web');
    expect(mapPlatform('android', iphone)).toBe('android');
  });

  test('other browsers get Google Maps web links', () => {
    expect(externalMapUrl(coord, 'x', 'walk', 'web')).toBe('https://www.google.com/maps/dir/?api=1&destination=36.070456,-84.860123&travelmode=walking');
  });
});
