/** Delete a spot with Undo (the spot card, the Spots list, the spot page). Real SQL, demo spots only. */
const dialogs = vi.hoisted(() => ({
  confirmDialog: vi.fn(async (..._a: unknown[]) => true),
  /** What the snackbar ends with: 'undo' (Undo tapped) or 'timeout'. */
  undoRole: 'timeout' as string,
  presentToast: vi.fn(),
}));
vi.mock('../../src/composables/dialogs', () => ({
  confirmDialog: dialogs.confirmDialog,
  presentToast: async (opts: unknown) => {
    dialogs.presentToast(opts);
    return { onDidDismiss: async () => ({ role: dialogs.undoRole }) };
  },
}));

import { deleteSpotWithUndo, UNDO_MS } from '../../src/composables/deleteSpot';
import { mapBus } from '../../src/lib/mapBus';
import { draftWaypoint, getWaypoint, insertWaypoint, type Waypoint } from '../../src/lib/markups';
import { files } from '../helpers/fakeFiles';

const spot = (): Waypoint => ({
  ...draftWaypoint(-84.86, 36.08, 'stand', 'Ridge stand'),
  id: 'wp1',
  created: 1_790_000_000_000,
  facing: 300,
  fov: 100,
  notes: 'Works on a west wind',
  photos: ['photos/wp1-a.jpg'],
});

beforeEach(async () => {
  mapBus.reset();
  dialogs.confirmDialog.mockClear().mockResolvedValue(true);
  dialogs.presentToast.mockClear();
  dialogs.undoRole = 'timeout';
  files.set('photos/wp1-a.jpg', 'jpeg');
  await insertWaypoint(spot());
});

test('asks "Delete <name>?" first; Cancel keeps it', async () => {
  dialogs.confirmDialog.mockResolvedValueOnce(false);
  expect(await deleteSpotWithUndo(spot())).toBe('kept');
  expect(dialogs.confirmDialog).toHaveBeenCalledWith('Delete Ridge stand?', expect.any(String), 'Delete', true);
  expect(await getWaypoint('wp1')).not.toBeNull();
  expect(dialogs.presentToast).not.toHaveBeenCalled();
});

test('gone at once (the map re-reads), Undo offered; no Undo: the photos go too', async () => {
  const onGone = vi.fn(async () => expect(await getWaypoint('wp1')).toBeNull());
  expect(await deleteSpotWithUndo(spot(), { onGone })).toBe('deleted');
  expect(onGone).toHaveBeenCalled();
  expect(mapBus.markupsVersion).toBe(1);
  expect(dialogs.presentToast).toHaveBeenCalledWith(
    expect.objectContaining({ message: 'Deleted Ridge stand', duration: UNDO_MS, buttons: [expect.objectContaining({ text: 'Undo' })] }),
  );
  expect(await getWaypoint('wp1')).toBeNull();
  expect(files.has('photos/wp1-a.jpg')).toBe(false);
});

test('Undo puts it back exactly as it was, photos and all', async () => {
  dialogs.undoRole = 'undo';
  const onBack = vi.fn();
  expect(await deleteSpotWithUndo(spot(), { onBack })).toBe('undone');
  expect(await getWaypoint('wp1')).toEqual(spot());
  expect(files.has('photos/wp1-a.jpg')).toBe(true);
  expect(onBack).toHaveBeenCalledWith(spot());
  expect(mapBus.markupsVersion).toBe(2);
});

test('a spot already gone: nothing to undo', async () => {
  expect(await deleteSpotWithUndo({ id: 'nope', name: 'Old blind' })).toBe('kept');
  expect(dialogs.presentToast).not.toHaveBeenCalled();
});
