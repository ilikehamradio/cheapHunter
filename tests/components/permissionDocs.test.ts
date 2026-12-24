/** Written permission: each slip has a visible Delete that asks first and offers Undo; no hidden long-press (A36). Real SQL. */
import { flushPromises, mount } from '@vue/test-utils';

vi.mock('@capacitor/camera', () => ({ Camera: {}, MediaTypeSelection: { Photo: 'photo' } }));
vi.mock('@capawesome/capacitor-file-picker', () => ({ FilePicker: {} }));
const undo = vi.hoisted(() => ({ role: 'timeout' as string, shown: [] as unknown[] }));
const dialogs = vi.hoisted(() => ({
  confirmDialog: vi.fn(async () => true),
  showAlert: vi.fn(),
  presentToast: vi.fn(async (o: unknown) => {
    undo.shown.push(o);
    return { onDidDismiss: async () => ({ role: undo.role }) };
  }),
}));
vi.mock('../../src/composables/dialogs', () => dialogs);

import PermissionDocs from '../../src/components/PermissionDocs.vue';
import { getDb } from '../../src/lib/db';
import { listPermissionDocs } from '../../src/lib/markups';
import { files } from '../helpers/fakeFiles';

const KEY = 'test:parcel-1';
beforeEach(async () => {
  const db = await getDb();
  await db.run('DELETE FROM permission_docs');
  await db.run(`INSERT INTO permission_docs (id, feature_key, uri, mime, name, created) VALUES ('d1', ?, 'permission/d1.pdf', 'application/pdf', 'slip.pdf', 1)`, KEY);
  files.set('permission/d1.pdf', new Uint8Array([37, 80, 68, 70]));
  undo.shown.length = 0;
  dialogs.confirmDialog.mockClear();
});

test('a visible 44 px trash on each slip, a plain hint, and no long-press or right-click delete', async () => {
  const w = mount(PermissionDocs, { props: { featureKey: KEY } });
  await flushPromises();
  expect(w.find('[data-test=slip-delete-d1]').attributes('aria-label')).toMatch(/^Delete this PDF from /);
  expect(w.text()).toContain('Tap a slip to see it full size.');
  expect(w.text()).not.toContain('long-press');
  await w.find('.tile').trigger('contextmenu');
  await w.find('.tile').trigger('touchstart');
  await flushPromises();
  expect(dialogs.confirmDialog).not.toHaveBeenCalled();
});

test('Delete asks, hides the slip, and Undo brings it back with its file', async () => {
  undo.role = 'undo';
  const w = mount(PermissionDocs, { props: { featureKey: KEY } });
  await flushPromises();
  await w.find('[data-test=slip-delete-d1]').trigger('click');
  await flushPromises();
  expect(dialogs.confirmDialog).toHaveBeenCalledWith('Delete this permission slip?', expect.any(String), 'Delete', true);
  expect(undo.shown[0]).toMatchObject({ message: 'Permission slip deleted', buttons: [{ text: 'Undo' }] });
  expect(w.find('[data-test=slip-delete-d1]').exists()).toBe(true);
  expect((await listPermissionDocs(KEY)).length).toBe(1);
  expect(files.has('permission/d1.pdf')).toBe(true);
});

test('without Undo, the slip and its file are deleted', async () => {
  undo.role = 'timeout';
  const w = mount(PermissionDocs, { props: { featureKey: KEY } });
  await flushPromises();
  await w.find('[data-test=slip-delete-d1]').trigger('click');
  await flushPromises();
  expect(w.find('[data-test=slip-delete-d1]').exists()).toBe(false);
  expect(await listPermissionDocs(KEY)).toEqual([]);
});
