/** The permission tracker: the always-visible storage note (stronger in New Jersey) and named boxes. Real SQL. */
import { flushPromises, mount } from '@vue/test-utils';

const leave = vi.hoisted(() => [] as (() => void)[]);
const router = vi.hoisted(() => ({ push: vi.fn(), back: vi.fn(), navigate: vi.fn(), canGoBack: () => true }));
vi.mock('@ionic/vue', async () => {
  const { defineComponent, h } = await import('vue');
  const slot = (name: string) => defineComponent({ name, setup: (_, { slots }) => () => h('div', slots.default?.()) });
  return {
    IonBackButton: slot('IonBackButton'), IonButtons: slot('IonButtons'), IonContent: slot('IonContent'), IonHeader: slot('IonHeader'),
    IonPage: slot('IonPage'), IonTitle: slot('IonTitle'), IonToolbar: slot('IonToolbar'), IonFooter: slot('IonFooter'),
    useIonRouter: () => router,
    useBackButton: () => {},
    onIonViewWillLeave: (fn: () => void) => leave.push(fn),
  };
});
const route = vi.hoisted(() => ({ params: { key: '' } as Record<string, string>, query: {} as Record<string, string> }));
vi.mock('vue-router', () => ({ useRoute: () => route }));
vi.mock('@capacitor/camera', () => ({ Camera: {}, MediaTypeSelection: { Photo: 'photo' } }));
vi.mock('../../src/composables/dialogs', () => ({ confirmDialog: vi.fn(async () => true), showAlert: vi.fn(), toast: vi.fn(), choose: vi.fn() }));

import ParcelPage from '../../src/views/ParcelPage.vue';
import { getDb } from '../../src/lib/db';
import { CONTACT_NJ_NOTE, CONTACT_STORAGE_NOTE } from '../../src/lib/markups';

/** A made-up parcel around (lon, lat). */
async function parcel(key: string, lon: number, lat: number) {
  const db = await getDb();
  await db.run(
    `INSERT INTO features (key, kind, source_id, acres, cls, geom, minx, miny, maxx, maxy, updated) VALUES (?, 'parcel', 'custom-test', 40, 'private', '{}', ?, ?, ?, ?, 0)`,
    key, lon - 0.001, lat - 0.001, lon + 0.001, lat + 0.001,
  );
}
async function open(key: string) {
  route.params = { key };
  const w = mount(ParcelPage);
  await flushPromises();
  return w;
}

test('the storage note sits right above the boxes, outside New Jersey without the Daniel’s Law line', async () => {
  await parcel('test:nm', -108.45, 33.30);
  const w = await open('test:nm');
  const note = w.find('[data-test=contact-note]');
  expect(note.exists()).toBe(true);
  expect(note.attributes('role')).toBe('note');
  expect(note.text()).toContain(CONTACT_STORAGE_NOTE);
  expect(note.text()).toContain('backups');
  expect(w.find('[data-test=contact-nj-note]').exists()).toBe(false);
  // the note comes before the name box in the form
  const html = w.html();
  expect(html.indexOf('data-test="contact-note"')).toBeLessThan(html.indexOf('Landowner’s name'));
  // the footer no longer claims everything stays on the phone
  expect(w.text()).not.toContain('They stay on this phone');
  await w.find('[data-test=backup-settings]').trigger('click');
  expect(router.push).toHaveBeenCalledWith('/more');
});

test('on a New Jersey parcel the note adds the Daniel’s Law line', async () => {
  await parcel('test:nj', -74.6, 40.3);
  const w = await open('test:nj');
  const nj = w.find('[data-test=contact-nj-note]');
  expect(nj.exists()).toBe(true);
  expect(nj.text()).toContain(CONTACT_NJ_NOTE);
  expect(w.find('[data-test=contact-note]').text()).toContain(CONTACT_STORAGE_NOTE);
});

test('every tracker box keeps a visible name once filled in (A32)', async () => {
  await parcel('test:nm2', -108.46, 33.31);
  const w = await open('test:nm2');
  const names = ['Landowner’s name', 'Phone', 'Email', 'Notes'];
  const fields = w.findAll('label.field');
  expect(fields.map((f) => f.find('.field-label').text())).toEqual(names);
  for (const f of fields) {
    const box = f.find('input, textarea');
    expect(box.exists()).toBe(true);
    await box.setValue(box.element.tagName === 'TEXTAREA' ? 'Met at the gate' : 'Pat Example');
  }
  // filled in, each box still sits inside its label
  expect(w.findAll('label.field').map((f) => f.find('.field-label').text())).toEqual(names);
});

test('a link to land that is not on this phone shows a plain message and a way back to the map (A16)', async () => {
  const w = await open('no-such-parcel-key');
  const empty = w.find('[data-test=parcel-missing]');
  expect(empty.exists()).toBe(true);
  expect(empty.text()).toContain("This land isn't on this phone");
  expect(empty.findAll('button').some((b) => b.text().includes('Back to the map'))).toBe(true);
});

test('land gone from this phone with a contact still saved shows the contact, with Call and Remove (A3)', async () => {
  const db = await getDb();
  await db.run(
    'INSERT INTO landowner_contacts (feature_key, owner, status, phone, email, notes, updated) VALUES (?, ?, ?, ?, ?, ?, ?)',
    'gone-parcel', 'Pat Example', 'granted', '555-0100', null, 'Gate code on the card', 0,
  );
  const w = await open('gone-parcel');
  const empty = w.find('[data-test=parcel-missing]');
  expect(empty.text()).toContain('your saved contact is still here');
  const c = w.get('[data-test=parcel-orphan]').text();
  for (const t of ['Pat Example', 'Permission granted', '555-0100', 'Gate code on the card']) expect(c).toContain(t);
  expect(w.find('[data-test=orphan-call]').exists()).toBe(true);
  expect(empty.findAll('button').some((b) => b.text().includes('Back to the map'))).toBe(true);
  await w.get('[data-test=orphan-remove]').trigger('click');
  await flushPromises();
  expect(await db.first('SELECT 1 AS x FROM landowner_contacts WHERE feature_key = ?', 'gone-parcel')).toBeFalsy();
  expect(w.find('[data-test=parcel-orphan]').exists()).toBe(false);
  // without a contact: no contact block, no Call or Remove
  const w2 = await open('no-such-parcel-key-2');
  expect(w2.find('[data-test=parcel-orphan]').exists()).toBe(false);
  expect(w2.find('[data-test=orphan-remove]').exists()).toBe(false);
});

describe('fewest taps: a status tap saves, typed changes save on leaving', () => {
  const contact = async (key: string) => (await getDb()).first<{ status: string; owner: string | null; notes: string | null }>(
    'SELECT status, owner, notes FROM landowner_contacts WHERE feature_key = ?', key);
  const chip = (w: Awaited<ReturnType<typeof open>>, label: string) => w.findAll('.chips button, .chips .chip, .chips *').find((c) => c.text() === label)!;

  test('tapping a status saves it at once, with no Save tap', async () => {
    await parcel('test:tap', -108.47, 33.32);
    const w = await open('test:tap');
    await chip(w, 'Letter sent').trigger('click');
    await flushPromises();
    expect((await contact('test:tap'))?.status).toBe('letter');
    await chip(w, 'Called / visited').trigger('click');
    await flushPromises();
    expect((await contact('test:tap'))?.status).toBe('called');
    w.unmount();
  });

  test('"Not contacted" on land you do not track yet adds nothing', async () => {
    await parcel('test:none', -108.48, 33.33);
    const w = await open('test:none');
    await chip(w, 'Not contacted').trigger('click');
    w.unmount();
    await flushPromises();
    expect(await contact('test:none')).toBeFalsy();
  });

  test('a typed name and notes are kept when you go Back without tapping Save', async () => {
    await parcel('test:back', -108.49, 33.34);
    const w = await open('test:back');
    await w.findAll('label.field')[0].find('input').setValue('Pat Example');
    await w.findAll('label.field')[3].find('textarea').setValue('Gate code is with the neighbor');
    w.unmount();
    await flushPromises();
    expect(await contact('test:back')).toEqual({ status: 'none', owner: 'Pat Example', notes: 'Gate code is with the neighbor' });
  });

  test('leaving to another screen (the page stays in the stack) saves too; nothing changed saves nothing', async () => {
    await parcel('test:leave', -108.50, 33.35);
    leave.length = 0;
    const w = await open('test:leave');
    leave.forEach((fn) => fn());
    await flushPromises();
    expect(await contact('test:leave')).toBeFalsy();
    await w.findAll('label.field')[1].find('input').setValue('555-0100');
    leave.forEach((fn) => fn());
    await flushPromises();
    await expect((await getDb()).first('SELECT phone FROM landowner_contacts WHERE feature_key = ?', 'test:leave')).resolves.toEqual({ phone: '555-0100' });
    w.unmount();
  });

  test('Remove from contacts is not undone by the save on leaving', async () => {
    await parcel('test:rm', -108.51, 33.36);
    const w = await open('test:rm');
    await chip(w, 'Denied').trigger('click');
    await flushPromises();
    await w.findAll('label.field')[3].find('textarea').setValue('typed, then removed');
    const rm = w.findAll('button').find((b) => b.text().includes('Remove from contacts'))!;
    await rm.trigger('click');
    await flushPromises();
    w.unmount();
    await flushPromises();
    expect(await contact('test:rm')).toBeFalsy();
  });
});
