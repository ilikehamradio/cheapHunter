/** The spot editor's harvest time: defaults on new spots, kept values, "not set" on older spots. Real SQL. */
import { flushPromises, mount } from '@vue/test-utils';

// ---- boundaries ----
const router = vi.hoisted(() => ({ push: vi.fn(), back: vi.fn(), navigate: vi.fn(), canGoBack: () => true }));
vi.mock('@ionic/vue', async () => {
  const { defineComponent, h } = await import('vue');
  const slot = (name: string) => defineComponent({ name, setup: (_, { slots }) => () => h('div', slots.default?.()) });
  return {
    IonBackButton: slot('IonBackButton'), IonButtons: slot('IonButtons'), IonContent: slot('IonContent'), IonHeader: slot('IonHeader'),
    IonPage: slot('IonPage'), IonTitle: slot('IonTitle'), IonToolbar: slot('IonToolbar'), IonFooter: slot('IonFooter'),
    useIonRouter: () => router,
    useBackButton: (_p: number, h: () => void) => { backHandler.fn = h; },
  };
});
const backHandler = vi.hoisted(() => ({ fn: null as null | (() => void) }));
const route = vi.hoisted(() => ({ params: { id: 'new' } as Record<string, string>, query: {} as Record<string, string>, live: null as any }));
vi.mock('vue-router', async () => {
  const { reactive } = await import('vue');
  route.live = reactive(route);
  return { useRoute: () => route.live };
});
vi.mock('@capacitor/camera', () => ({ Camera: {}, MediaTypeSelection: { Photo: 'photo' } }));
vi.mock('../../src/lib/platform/location', () => ({ lastKnownFix: vi.fn(async () => null) }));
const dialogs = vi.hoisted(() => ({ confirmDialog: vi.fn(async () => true), showAlert: vi.fn(), toast: vi.fn(), choose: vi.fn(async (..._a: unknown[]): Promise<string | null> => 'discard'), presentToast: vi.fn(async (..._a: unknown[]) => ({ onDidDismiss: async () => ({ role: 'timeout' }) })) }));
vi.mock('../../src/composables/dialogs', () => dialogs);
vi.mock('../../src/composables/shareSpot', () => ({ shareSpot: vi.fn() }));
vi.mock('../../src/composables/mapApp', () => ({ openInMapApp: vi.fn() }));

import WaypointPage from '../../src/views/WaypointPage.vue';
import { settleSpotEditors, spotEditorsOpen } from '../../src/lib/spotEdits';
import { mapBus } from '../../src/lib/mapBus';
import { getDb } from '../../src/lib/db';
import { fromLocalInput, takenDate, toLocalInput } from '../../src/lib/game';
import { draftWaypoint, getWaypoint, insertWaypoint } from '../../src/lib/markups';

const left: { unmount: () => void }[] = [];
async function open(id: string, query: Record<string, string> = {}) {
  route.params = { id };
  route.query = query;
  const w = mount(WaypointPage);
  left.push(w);
  await flushPromises();
  return w;
}
const typeCell = (w: ReturnType<typeof mount>, label: string) => w.findAll('button.cell').find((b) => b.text() === label)!;
const takenInput = (w: ReturnType<typeof mount>) => w.find('input[aria-label="Date and time taken"]');
const save = async (w: ReturnType<typeof mount>) => {
  await w.findAll('button').find((b) => b.text().includes('Save'))!.trigger('click');
  await flushPromises();
};

beforeEach(() => router.back.mockClear());

test('a new spot switched to Harvest gets "now"; a time the user set is kept through type changes and saved', async () => {
  const before = Date.now();
  const w = await open('new', { lon: '-89.8', lat: '39.9' });
  expect(takenInput(w).exists()).toBe(false); // a Pin has no harvest details
  await typeCell(w, 'Harvest').trigger('click');
  const shown = fromLocalInput((takenInput(w).element as HTMLInputElement).value)!;
  expect(shown).toBeGreaterThanOrEqual(before - 60e3); // the input shows minutes
  expect(shown).toBeLessThanOrEqual(Date.now());
  expect(w.find('[data-test=taken-unset]').exists()).toBe(false);

  const picked = new Date(2026, 10, 14, 6, 42).getTime();
  await takenInput(w).setValue(toLocalInput(picked));
  await typeCell(w, 'Sighting').trigger('click');
  expect(takenInput(w).exists()).toBe(false);
  await typeCell(w, 'Harvest').trigger('click');
  expect((takenInput(w).element as HTMLInputElement).value).toBe('2026-11-14T06:42'); // not overwritten
  await save(w);
  const rows = await (await getDb()).all<{ icon: string; taken_at: number | null }>('SELECT icon, taken_at FROM waypoints');
  expect(rows).toEqual([{ icon: 'harvest', taken_at: picked }]);
});

test('a new harvest whose time is cleared saves with none ("not set")', async () => {
  const w = await open('new', { lon: '-89.8', lat: '39.9' });
  await typeCell(w, 'Harvest').trigger('click');
  await takenInput(w).setValue('');
  expect(w.find('[data-test=taken-unset]').text()).toContain('Not set');
  // a new spot has no "date marked" to offer: only "Now"
  expect(w.find('[data-test=taken-unset]').text()).not.toContain('Use date marked');
  await save(w);
  expect(await (await getDb()).first('SELECT taken_at FROM waypoints')).toEqual({ taken_at: null });
});

test('an older harvest shows "Not set" and is not filled in until the user taps "Use date marked"', async () => {
  const created = new Date(2026, 10, 15, 7, 30).getTime();
  await insertWaypoint({ ...draftWaypoint(-89.8, 39.9, 'harvest', 'Old buck'), id: 'old', created, game: 'deer', takenAt: null });
  const w = await open('old');
  expect((takenInput(w).element as HTMLInputElement).value).toBe('');
  const unset = w.find('[data-test=taken-unset]');
  expect(unset.text()).toContain('Not set');
  const use = unset.findAll('button').find((b) => b.text() === `Use date marked (${takenDate(created)})`)!;
  expect(use.exists()).toBe(true);

  // saving without touching it keeps it empty: no silent backfill
  await save(w);
  expect((await getWaypoint('old'))!.takenAt).toBeNull();

  const again = await open('old');
  await again.find('[data-test=taken-unset]').findAll('button').find((b) => b.text().startsWith('Use date marked'))!.trigger('click');
  expect((takenInput(again).element as HTMLInputElement).value).toBe('2026-11-15T07:30');
  expect(again.find('[data-test=taken-unset]').exists()).toBe(false);
  await save(again);
  expect((await getWaypoint('old'))!.takenAt).toBe(created);
});

test('a saved spot changed to Harvest is not given a time automatically', async () => {
  await insertWaypoint({ ...draftWaypoint(-89.8, 39.9, 'pin', 'P'), id: 'p' });
  const w = await open('p');
  await typeCell(w, 'Harvest').trigger('click');
  expect((takenInput(w).element as HTMLInputElement).value).toBe('');
  expect(w.find('[data-test=taken-unset]').text()).toContain('Use date marked');
});

test('a blank or spaces-only name is refused on Save (the map card quick edit uses the same rule); names are trimmed', async () => {
  const id = 'name-test';
  await insertWaypoint({ ...draftWaypoint(-89.8, 39.9, 'stand', 'Name test stand'), id });
  const w = await open(id);
  await w.get('[data-test=spot-name]').setValue('   ');
  await save(w);
  expect(w.find('[data-test=spot-name-err]').text()).toBe('Give the spot a name.');
  expect(router.back).not.toHaveBeenCalled();
  expect((await getWaypoint(id))!.name).toBe('Name test stand');
  await w.get('[data-test=spot-name]').setValue('  Oak stand ');
  expect(w.find('[data-test=spot-name-err]').exists()).toBe(false);
  await save(w);
  expect((await getWaypoint(id))!.name).toBe('Oak stand');
});

test('the mini map\'s Move: the place follows the drag live in the Latitude / Longitude boxes, and Save keeps it', async () => {
  const id = 'move-test';
  await insertWaypoint({ ...draftWaypoint(-108.45, 33.3, 'stand', 'Move test stand'), id, facing: 90 });
  const w = await open(id);
  const { default: FacingEditor } = await import('../../src/components/FacingEditor.vue');
  const fe = w.findComponent(FacingEditor);
  expect(fe.props('movable')).toBe(true);
  fe.vm.$emit('move', [-108.4499, 33.3001]);
  await flushPromises();
  expect((w.get('input[aria-label="Latitude"]').element as HTMLInputElement).value).toBe('33.300100');
  expect((w.get('input[aria-label="Longitude"]').element as HTMLInputElement).value).toBe('-108.449900');
  expect((await getWaypoint(id))!.lat).toBe(33.3); // not until Save
  await save(w);
  expect(await getWaypoint(id)).toMatchObject({ lat: 33.3001, lon: -108.4499 });
});

// ---- leaving with unsaved changes ----
const pageBack = async (w: ReturnType<typeof mount>) => {
  await w.find('[data-test=page-back]').trigger('click');
  await flushPromises();
};

test('Back with nothing changed leaves without asking', async () => {
  dialogs.choose.mockClear();
  await insertWaypoint({ ...draftWaypoint(-108.45, 33.3, 'stand', 'Ridge stand'), id: 'same' });
  const w = await open('same');
  await pageBack(w);
  expect(dialogs.choose).not.toHaveBeenCalled();
  expect(router.back).toHaveBeenCalledTimes(1);
});

test('Back with a changed note asks "Keep your changes?": dismissed stays, Discard leaves unsaved, Save saves', async () => {
  await insertWaypoint({ ...draftWaypoint(-108.45, 33.3, 'stand', 'Ridge stand'), id: 'chg' });
  const w = await open('chg');
  await w.find('textarea.notes').setValue('Works on a SW wind');
  dialogs.choose.mockClear();
  dialogs.choose.mockResolvedValueOnce(null);
  await pageBack(w);
  expect(dialogs.choose.mock.calls[0][0]).toBe('Keep your changes?');
  expect(router.back).not.toHaveBeenCalled();
  dialogs.choose.mockResolvedValueOnce('discard');
  await pageBack(w);
  expect(router.back).toHaveBeenCalledTimes(1);
  expect((await getWaypoint('chg'))!.notes).toBeFalsy();
  router.back.mockClear();
  dialogs.choose.mockResolvedValueOnce('save');
  await pageBack(w);
  expect(router.back).toHaveBeenCalledTimes(1);
  expect((await getWaypoint('chg'))!.notes).toBe('Works on a SW wind');
});

test('Android back asks the same question', async () => {
  const w = await open('new', { lon: '-108.45', lat: '33.3' });
  await typeCell(w, 'Tree Stand').trigger('click');
  dialogs.choose.mockClear();
  dialogs.choose.mockResolvedValueOnce(null);
  backHandler.fn!();
  await flushPromises();
  expect(dialogs.choose).toHaveBeenCalledTimes(1);
  expect(router.back).not.toHaveBeenCalled();
});

test('a new spot opens on its name and type, and Save sits in the fixed bar at the bottom', async () => {
  const w = await open('new', { lon: '-108.45', lat: '33.3' });
  const html = w.html();
  expect(html.indexOf('Type')).toBeLessThan(html.indexOf('Navigate here'));
  expect(w.find('[data-test=save-bar] [data-test=spot-save]').exists()).toBe(true);
  expect(w.find('[data-test=save-bar]').text()).toContain('Cancel');
});

test('a link to a spot that is not on this phone says so, with a way to the map and the spot list (A16)', async () => {
  router.push.mockClear();
  router.navigate.mockClear();
  const w = await open('gone-spot-id');
  const empty = w.find('[data-test=spot-missing]');
  expect(empty.exists()).toBe(true);
  expect(empty.text()).toContain("This spot isn't on this phone");
  expect(empty.text()).toContain('It may have been deleted');
  expect(w.find('[data-test=save-bar]').exists()).toBe(false);
  await empty.findAll('button').find((b) => b.text().includes('All spots'))!.trigger('click');
  expect(router.push).toHaveBeenCalledWith('/spots');
  await empty.findAll('button').find((b) => b.text().includes('Back to the map'))!.trigger('click');
  expect(router.navigate).toHaveBeenCalledWith('/', 'back', 'replace');
});

test('Delete spot asks nothing, goes back, and offers Undo there', async () => {
  await insertWaypoint({ ...draftWaypoint(-84.86, 36.08, 'stand', 'Ridge stand'), id: 'del1' });
  const w = await open('del1');
  await w.get('[data-test=spot-delete]').trigger('click');
  await flushPromises();
  expect(dialogs.confirmDialog).not.toHaveBeenCalled();
  expect(router.back).toHaveBeenCalled();
  expect(dialogs.presentToast).toHaveBeenCalledWith(expect.objectContaining({ message: 'Deleted Ridge stand', buttons: [expect.objectContaining({ text: 'Undo' })] }));
  expect(await getWaypoint('del1')).toBeNull();
});

describe('a place shared from another app', () => {
  const q = { lon: '-108.45', lat: '33.3', from: 'share', name: 'Ridge stand' };
  const count = async () => (await (await getDb()).first<{ n: number }>('SELECT count(*) AS n FROM waypoints'))!.n;
  beforeEach(() => {
    left.splice(0).forEach((w) => w.unmount());
    router.navigate.mockClear();
    dialogs.choose.mockClear();
    mapBus.setSearchPin(null);
  });

  test('filled in, nothing saved until Save; Save shows it on the map', async () => {
    const w = await open('new', q);
    expect((w.get('[data-test=spot-name]').element as HTMLInputElement).value).toBe('Ridge stand');
    expect((w.get('input[aria-label=Latitude]').element as HTMLInputElement).value).toBe('33.300000');
    expect((w.get('input[aria-label=Longitude]').element as HTMLInputElement).value).toBe('-108.450000');
    expect(w.get('[data-test=from-share]').text()).toContain('Shared place');
    expect(await count()).toBe(0);
    await save(w);
    expect(await count()).toBe(1);
    expect(mapBus.flyTarget!.center).toEqual([-108.45, 33.3]);
    expect(mapBus.selectedSpot).toBeTruthy();
    expect(router.navigate).toHaveBeenCalledWith('/', 'back', 'replace');
  });

  test('See it on the map first: a pin with the name, nothing saved', async () => {
    const w = await open('new', q);
    await w.get('[data-test=see-on-map]').trigger('click');
    await flushPromises();
    expect(mapBus.searchPin).toEqual({ coord: [-108.45, 33.3], label: 'Ridge stand' });
    expect(await count()).toBe(0);
  });

  test('Back saves nothing', async () => {
    const w = await open('new', q);
    backHandler.fn!();
    await flushPromises();
    expect(router.back).toHaveBeenCalled();
    expect(await count()).toBe(0);
    w.unmount();
  });

  test('Back from a screen opened over it (photos shared meanwhile) keeps what was typed', async () => {
    const w = await open('new', q);
    await w.get('[data-test=spot-name]').setValue('My edit');
    route.live.params = {};
    route.live.query = {};
    await flushPromises();
    route.live.params = { id: 'new' };
    route.live.query = { ...q };
    await flushPromises();
    expect((w.get('[data-test=spot-name]').element as HTMLInputElement).value).toBe('My edit');
  });

  test('Android back with another screen over this one goes to that screen, asking nothing', async () => {
    const w = await open('new', q);
    await w.get('[data-test=spot-name]').setValue('My edit');
    w.element.classList.add('ion-page-hidden');
    const next = vi.fn();
    (backHandler.fn as unknown as (n: () => void) => void)(next);
    expect(next).toHaveBeenCalledOnce();
    expect(dialogs.choose).not.toHaveBeenCalled();
  });

  test('another place shared: unsaved changes are asked about; dismissed stays, Discard and Save go on', async () => {
    const w = await open('new', q);
    expect(await settleSpotEditors()).toBe(true); // nothing changed: nothing asked
    expect(dialogs.choose).not.toHaveBeenCalled();
    await w.get('[data-test=spot-name]').setValue('My edit');
    dialogs.choose.mockResolvedValueOnce(null);
    expect(await settleSpotEditors()).toBe(false);
    expect((w.get('[data-test=spot-name]').element as HTMLInputElement).value).toBe('My edit');
    dialogs.choose.mockResolvedValueOnce('discard');
    expect(await settleSpotEditors()).toBe(true);
    expect(await count()).toBe(0);
    dialogs.choose.mockResolvedValueOnce('save');
    expect(await settleSpotEditors()).toBe(true);
    expect(await count()).toBe(1);
    w.unmount();
    expect(spotEditorsOpen()).toBe(false);
  });

  test.each([{ lon: '-108.45', lat: '95' }, { lon: '200', lat: '33' }, { lon: 'x', lat: '33' }, {}])('junk coordinates %j go back, no spot', async (query) => {
    const w = await open('new', query as Record<string, string>);
    expect(router.back).toHaveBeenCalled();
    expect(w.find('[data-test=spot-name]').exists()).toBe(false);
  });

  test('a new spot from the map has no shared line', async () => {
    const w = await open('new', { lon: '-108.45', lat: '33.3' });
    expect(w.find('[data-test=from-share]').exists()).toBe(false);
  });
});
