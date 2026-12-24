/** The yes/no question with a "Don't ask again" box (Record asks it first). */
const create = vi.hoisted(() => vi.fn());
vi.mock('@ionic/vue', () => ({ alertController: { create }, actionSheetController: {}, toastController: {} }));

import { confirmWithBox } from '../../src/composables/dialogs';

const answer = (role: string, values?: string[]) =>
  create.mockResolvedValueOnce({ present: vi.fn(), onDidDismiss: async () => ({ role, data: values ? { values } : undefined }) });

beforeEach(() => create.mockReset());

test('shows the box unchecked, Cancel and the OK button, and no tap-away dismiss', async () => {
  answer('confirm', []);
  expect(await confirmWithBox('Start recording your walk?', 'It keeps going.', 'Start', "Don't ask again")).toEqual({ checked: false });
  const opts = create.mock.calls[0][0];
  expect(opts.backdropDismiss).toBe(false);
  expect(opts.inputs).toEqual([{ type: 'checkbox', label: "Don't ask again", value: 'checked', checked: false }]);
  expect(opts.buttons.map((b: { text: string }) => b.text)).toEqual(['Cancel', 'Start']);
});

test('reports the box when checked', async () => {
  answer('confirm', ['checked']);
  expect(await confirmWithBox('Q', 'M', 'Start', 'Box')).toEqual({ checked: true });
});

test('Cancel: null, even with the box checked', async () => {
  answer('cancel', ['checked']);
  expect(await confirmWithBox('Q', 'M', 'Start', 'Box')).toBeNull();
});
