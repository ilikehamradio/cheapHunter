/** The permission tracker: the always-visible storage note (stronger in New Jersey) and named boxes. Real SQL. */
import { flushPromises, mount } from '@vue/test-utils';

const router = vi.hoisted(() => ({ push: vi.fn(), back: vi.fn(), navigate: vi.fn(), canGoBack: () => true }));
vi.mock('@ionic/vue', async () => {
  const { defineComponent, h } = await import('vue');
  const slot = (name: string) => defineComponent({ name, setup: (_, { slots }) => () => h('div', slots.default?.()) });
  return {
    IonBackButton: slot('IonBackButton'), IonButtons: slot('IonButtons'), IonContent: slot('IonContent'), IonHeader: slot('IonHeader'),
    IonPage: slot('IonPage'), IonTitle: slot('IonTitle'), IonToolbar: slot('IonToolbar'), IonFooter: slot('IonFooter'),
    useIonRouter: () => router,
    useBackButton: () => {},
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
