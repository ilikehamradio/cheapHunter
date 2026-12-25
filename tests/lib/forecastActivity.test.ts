// Camera picker helpers and the activity scope: scope gating, the server's camera limits and its notice, and
// the Season log's activity scope (no sightings counts anywhere: the app counts in visits). All addresses, keys and data are made up.
import {
  ACTIVITY_NOTICE, camerasIn, canSeeActivity, selectionFor, type ServerPairing, type ServerProperty,
} from '../../src/lib/forecastServer';

const URL_ = 'https://forecast.example.com';
const props: ServerProperty[] = [
  { property_id: 1, name: 'North tract', cameras: [{ camera: 'cam-a', name: 'Water hole' }, { camera: 'cam-b', name: 'Trail' }] },
  { property_id: 2, name: 'South tract', cameras: [{ camera: 'cam-c', name: 'Meadow' }] },
];

describe('camera picker', () => {
  test('cameras of one property, or of every property', () => {
    expect(camerasIn(props, 1).map((c) => c.camera)).toEqual(['cam-a', 'cam-b']);
    expect(camerasIn(props, 2).map((c) => c.camera)).toEqual(['cam-c']);
    expect(camerasIn(props).map((c) => c.camera)).toEqual(['cam-a', 'cam-b', 'cam-c']);
    expect(camerasIn(null)).toEqual([]);
  });

  test('only the cameras the server listed for this key (a camera-limited share key)', () => {
    const limited: ServerProperty[] = [{ property_id: 2, name: 'South tract', cameras: [{ camera: 'cam-c', name: 'Meadow' }] }];
    expect(camerasIn(limited).map((c) => c.camera)).toEqual(['cam-c']);
    expect(camerasIn(limited, 1)).toEqual([]);
  });

  test('a camera wins over its property; nothing chosen asks for everything', () => {
    expect(selectionFor(1, 'cam-b')).toEqual({ cameras: ['cam-b'] });
    expect(selectionFor(1)).toEqual({ properties: [1] });
    expect(selectionFor()).toBeUndefined();
  });
});

describe('activity scope', () => {
  const base: ServerPairing = { url: URL_, token: 't', role: 'share', pairedAt: 0 };
  test('admins and keys with the activity scope only', () => {
    expect(canSeeActivity({ ...base, role: 'admin' })).toBe(true);
    expect(canSeeActivity({ ...base, scopes: ['forecast', 'activity'] })).toBe(true);
    expect(canSeeActivity({ ...base, scopes: ['forecast'] })).toBe(false);
    expect(canSeeActivity({ ...base })).toBe(false);
    expect(canSeeActivity(null)).toBe(false);
  });

  test("the notice is the server's own wording", () => {
    expect(ACTIVITY_NOTICE).toContain("You're responsible for following your state's laws.");
    expect(ACTIVITY_NOTICE).toContain('Some states restrict sharing recent game sightings or trail-camera data during hunting season.');
  });
});
