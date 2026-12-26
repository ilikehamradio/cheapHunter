/**
 * A fast double tap must never open the same dialog twice (release gate, made-up data): every dialog in
 * composables/dialogs.ts goes through one guard, and once() drops taps on a one-shot action still running.
 */
const made = vi.hoisted(() => [] as { opts: any; close: (v: unknown) => void }[]);
vi.mock('@ionic/vue', () => {
  const create = async (opts: any) => {
    let close!: (v: unknown) => void;
    const closed = new Promise((ok) => (close = ok));
    made.push({ opts, close });
    return { present: async () => {}, onDidDismiss: () => closed };
  };
  return { alertController: { create }, actionSheetController: { create }, toastController: {} };
});
vi.mock('../../src/components/icons', () => ({ iconDataUrl: () => '' }));

import { checklistDialog, choose, confirmDialog, confirmWithBox, once, passwordDialog, promptDialog, resetDialogsForTests, showAlert } from '../../src/composables/dialogs';

const tick = () => new Promise((r) => setTimeout(r, 0));
beforeEach(() => {
  made.length = 0;
  resetDialogsForTests();
});

/** Every kind of dialog the app has: [name, how to open it, what a dropped second ask answers, what closing the first answers]. */
const KINDS: [string, () => Promise<unknown>, unknown, unknown, unknown][] = [
  ['showAlert', () => showAlert('Could not save', 'No space left.'), undefined, { role: 'cancel' }, undefined],
  ['confirmDialog', () => confirmDialog('Disconnect from this server?', 'Words.', 'Disconnect', true), false, { role: 'destructive' }, true],
  ['promptDialog', () => promptDialog('Name this spot'), null, { role: 'confirm', data: { values: { v: 'North stand' } } }, 'North stand'],
  ['passwordDialog', () => passwordDialog('Backup password'), null, { role: 'confirm', data: { values: { v: 'pw' } } }, 'pw'],
  ['checklistDialog', () => checklistDialog('What to restore', [{ label: 'Spots', value: 'spots' }]), null, { role: 'confirm', data: { values: ['spots'] } }, ['spots']],
  ['confirmWithBox', () => confirmWithBox('Start recording your walk?', 'It keeps going.', 'Start', "Don't ask again"), null, { role: 'confirm', data: { values: [] } }, { checked: false }],
  ['choose', () => choose('Which spot?', [{ text: 'Feeder', value: 'a' }]), null, { role: undefined, data: 'a' }, 'a'],
];

test.each(KINDS)('%s: a double tap opens one box; the second ask answers as Cancel and does nothing', async (_name, open, canceled, closeWith, answer) => {
  const first = open();
  const second = open(); // the second tap, before the first box is even up
  await tick();
  const third = open(); // and a third, with the box showing
  await tick();
  expect(made).toHaveLength(1);
  expect(await second).toEqual(canceled);
  expect(await third).toEqual(canceled);
  made[0].close(closeWith);
  expect(await first).toEqual(answer);
});

test.each(KINDS)('%s: once closed, the same box opens again (the guard never sticks)', async (_name, open, _c, closeWith, answer) => {
  for (let i = 0; i < 3; i++) {
    const p = open();
    await tick();
    expect(made).toHaveLength(i + 1);
    made[i].close(closeWith);
    expect(await p).toEqual(answer);
  }
});

test('a box that fails to open does not block the next one', async () => {
  const ionic: any = await import('@ionic/vue');
  const real = ionic.alertController.create;
  ionic.alertController.create = async () => {
    throw new Error('no overlay');
  };
  await expect(confirmDialog('Delete this spot?', 'Words.')).rejects.toThrow('no overlay');
  ionic.alertController.create = real;
  const p = confirmDialog('Delete this spot?', 'Words.');
  await tick();
  expect(made).toHaveLength(1);
  made[0].close({ role: 'confirm' });
  expect(await p).toBe(true);
});

test('a different question still opens over the one showing (an error over a confirm), and junk words do not collide', async () => {
  void confirmDialog('Delete this spot?', 'Feeder');
  void confirmDialog('Delete this spot?', 'Creek crossing'); // another item: not the same box
  void showAlert('Delete this spot?', 'Feeder'); // same words, another kind
  void showAlert('', undefined);
  void showAlert('', '');
  await tick();
  expect(made.map((m) => m.opts.message)).toEqual(['Feeder', 'Creek crossing', 'Feeder', undefined]);
});

test('once(): taps while a one-shot action runs are dropped; it runs again afterwards, also after it fails', async () => {
  let runs = 0;
  let finish!: () => void;
  const act = once(async (n: number) => {
    runs++;
    await new Promise<void>((ok) => (finish = ok));
    if (n < 0) throw new Error('failed');
    return n * 2;
  });
  const a = act(2);
  const b = act(3);
  const c = act(4);
  expect(await b).toBeUndefined();
  expect(await c).toBeUndefined();
  expect(runs).toBe(1);
  finish();
  expect(await a).toBe(4);
  const d = act(-1);
  await tick();
  finish();
  await expect(d).rejects.toThrow('failed');
  const e = act(5);
  await tick();
  finish();
  expect(await e).toBe(10);
  expect(runs).toBe(3);
});
