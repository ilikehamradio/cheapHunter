// The app is killed mid-upload (swiped away, killed by Android, a flat battery): nothing on the phone or the server is
// left half-done, the next time the Upload screen says the run was cut off (and closes its batch on the server), and
// sending the same photos again saves each photo once. A made-up server that works like the real one: photos are
// streamed to a temporary file that's dropped if the phone goes away mid-photo, and a photo it has (same contents)
// answers "already". The "kill" is the page going away with requests still in flight that never answer, then a fresh
// screen started from what's kept on the phone.
import { Preferences } from '@capacitor/preferences';
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';

const picker = vi.hoisted(() => ({ files: [] as any[] }));
vi.mock('@ionic/vue', () => ({
  useIonRouter: () => ({ push: vi.fn(), navigate: vi.fn(), back: vi.fn(), canGoBack: () => false }),
  alertController: { create: vi.fn(async () => ({ present: async () => {}, onDidDismiss: async () => ({ role: 'confirm' }) })) },
  toastController: { create: vi.fn(async () => ({ present: async () => {} })) },
  actionSheetController: { create: vi.fn() },
  onIonViewWillLeave: () => {},
  onIonViewDidEnter: () => {},
}));
vi.mock('@capacitor-community/keep-awake', () => ({ KeepAwake: { keepAwake: vi.fn(async () => {}), allowSleep: vi.fn(async () => {}) } }));
vi.mock('vue-router', () => ({ useRoute: () => ({ query: {} }) }));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));
vi.mock('@capawesome/capacitor-file-picker', () => ({ FilePicker: { pickFiles: vi.fn(async () => ({ files: picker.files })) } }));

import { forecastServer, manualPairing, pair, resetLaunchStateForTests } from '../../src/lib/forecastServer';
import { markRun, takeCutOffRun } from '../../src/lib/serverUpload';
import ForecastUploadPage from '../../src/views/ForecastUploadPage.vue';

const URL_ = 'https://forecast.example.com';
const RUN_KEY = 'cheaphunter-upload-run';
const photo = (n: number) => ({ name: `IMG_000${n}.JPG`, size: 4, mimeType: 'image/jpeg', blob: new Blob([new Uint8Array([0xff, 0xd8, 0xff, n])]) });

/** The made-up server. */
let srv: {
  batches: Map<string, { open: boolean; finished: boolean; got: string[] }>;
  /** saved photos: contents -> how many times saved */
  saved: Map<string, number>;
  /** temporary files of photos still coming in */
  tmp: Set<string>;
  next: number;
  /** names whose request hangs: 'mid' (the phone dies mid-photo) or 'after' (saved, but the answer never arrives) */
  hang: Map<string, 'mid' | 'after'>;
  /** the requests left hanging, to "kill" the app: the server sees each connection drop */
  hung: (() => void)[];
  puts: string[];
  /** the photos the camera has (name and size), for /have; noHave: an older server without it */
  names: Set<string>;
  noHave?: boolean;
  haveCalls: any[];
};
const contents = async (b: Blob) => Array.from(new Uint8Array(await b.arrayBuffer())).join(',');

beforeEach(async () => {
  await Preferences.clear();
  forecastServer.loaded = false;
  forecastServer.pairing = null;
  forecastServer.blocked = null;
  resetLaunchStateForTests();
  picker.files = [1, 2, 3, 4, 5, 6].map(photo);
  srv = { batches: new Map(), saved: new Map(), tmp: new Set(), next: 1, hang: new Map(), hung: [], puts: [], names: new Set(), haveCalls: [] };
  (globalThis as any).fetch = vi.fn(async (url: string, init: any = {}) => {
    const u = new URL(url);
    const method = init.method ?? 'GET';
    const res = (status: number, body: any) => ({ ok: status < 400, status, json: async () => body });
    if (u.pathname === '/api/v1/health') return res(200, { ok: true, api_version: 1 });
    if (init.headers?.Authorization !== 'Bearer test-token') return res(401, {});
    if (u.pathname === '/api/v1/whoami') return res(200, { role: 'admin', scopes: ['forecast'], properties: null, cameras: null });
    if (u.pathname === '/api/v1/admin/uploads' && method === 'GET')
      return res(200, {
        target: { ok: true, kind: 'library', where: "the photo library on this server's own disk", problem: null, becomes_source: false },
        accepted: true, accepted_at: null, warning: null, reminder: '', limits: { max_file_bytes: 64_000_000, max_files: 5000 },
        cameras: [{ camera: 'creek', name: 'Creek crossing' }],
      });
    if (u.pathname === '/api/v1/admin/uploads' && method === 'POST') {
      const id = `upl_${srv.next++}`;
      srv.batches.set(id, { open: true, finished: false, got: [] });
      return res(201, { id, source: 'upload', state: 'copying', camera: 'creek' });
    }
    const m = u.pathname.match(/^\/api\/v1\/admin\/uploads\/(upl_\d+)\/(files|finish|have)$/);
    const b = m && srv.batches.get(m[1]);
    if (!m || !b) return res(404, {});
    if (m[2] === 'have') {
      if (srv.noHave) return res(404, { detail: 'Not Found' });
      const body = JSON.parse(init.body);
      srv.haveCalls.push(body);
      return res(200, { have: body.files.map((f: [string, number], i: number) => (srv.names.has(`${f[0]}|${f[1]}`) ? i : -1)).filter((i: number) => i >= 0) });
    }
    if (m[2] === 'finish') {
      if (!b.open) return res(409, { detail: 'finished already', finished: true });
      b.open = false;
      b.finished = true;
      return res(200, { id: m[1], state: 'done' });
    }
    if (!b.open) return res(409, { detail: 'finished already', finished: true });
    const name = u.searchParams.get('name')!;
    srv.puts.push(name);
    const tmp = `.up-${name}.part`;
    srv.tmp.add(tmp);
    const body = await contents(init.body);
    const store = () => {
      srv.tmp.delete(tmp);
      const had = srv.saved.has(body);
      srv.saved.set(body, (srv.saved.get(body) ?? 0) + (had ? 0 : 1));
      b.got.push(name);
      srv.names.add(`${name}|${init.body.size}`);
      return had ? 'already' : 'added';
    };
    const hang = srv.hang.get(name);
    if (hang) {
      srv.hang.delete(name);
      if (hang === 'after') store();
      // the answer never comes: the app is killed. The server sees the connection drop: a photo still coming in
      // has its temporary file removed (nothing is kept), one saved already stays saved
      return new Promise(() => srv.hung.push(() => srv.tmp.delete(tmp)));
    }
    return res(200, { name, result: store(), saved_as: name });
  });
});

const settle = async () => {
  for (let i = 0; i < 14; i++) await flushPromises();
};
async function show() {
  const w = mount(ForecastUploadPage);
  await settle();
  return w;
}
const btn = (w: any, t: string) => w.find(`[data-test="${t}"]`);
const kept = async () => JSON.parse((await Preferences.get({ key: RUN_KEY })).value ?? 'null');
/** Every saved photo was saved exactly once. */
const savedOnce = () => [...srv.saved.values()].every((n) => n === 1);

describe('the app is killed mid-upload', () => {
  test.each([
    ['asks the server first and sends only the missing photos', false],
    ['an older server without /have: sends them all, and it skips the ones it has', true],
  ])('next time: told it was cut off, the old batch is closed, nothing half-saved; the same photos again: %s', async (_, old) => {
    srv.noHave = old;
    await pair(manualPairing(URL_, 'test-token'));
    // photo 3 dies mid-photo; photo 4 is saved but its answer never arrives
    srv.hang.set('IMG_0003.JPG', 'mid').set('IMG_0004.JPG', 'after');
    const w = await show();
    await btn(w, 'choose').trigger('click');
    await settle();
    await btn(w, 'upload').trigger('click');
    await settle();
    // two at a time: 1 and 2 done, then 3 and 4 hang and nothing more is sent
    expect(srv.puts).toEqual(['IMG_0001.JPG', 'IMG_0002.JPG', 'IMG_0003.JPG', 'IMG_0004.JPG']);
    expect(btn(w, 'stop').exists()).toBe(true);
    // what's kept on the phone while it runs: counts and the camera, no photo, no path
    const mark = await kept();
    expect(mark).toMatchObject({ server: URL_, id: 'upl_1', camera: 'Creek crossing', total: 6, done: 2 });
    expect(JSON.stringify(mark)).not.toMatch(/IMG_|blob|path/i);

    // killed: the page and its requests are gone, the server sees the connections drop
    w.unmount();
    srv.hung.forEach((drop) => drop());
    expect(srv.tmp.size).toBe(0); // the half-received photo was not kept
    expect(srv.saved.size).toBe(3); // 1, 2 and 4
    expect(srv.batches.get('upl_1')!.open).toBe(true); // left open by the dead app

    // started again: the screen says so once and closes the old batch
    const w2 = await show();
    const note = btn(w2, 'cut-off');
    expect(note.exists()).toBe(true);
    expect(note.text()).toContain('2 of 6 photos to “Creek crossing”');
    expect(note.text()).toContain('nothing is saved twice');
    expect(srv.batches.get('upl_1')).toMatchObject({ open: false, finished: true });
    expect(await kept()).toBeNull();
    // nothing is uploading, nothing is picked: the same photos are picked again
    expect(btn(w2, 'stop').exists()).toBe(false);
    await btn(w2, 'choose').trigger('click');
    await settle();
    srv.puts.length = 0;
    srv.haveCalls.length = 0;
    await btn(w2, 'upload').trigger('click');
    await settle();
    // with /have only the missing photos go (names and sizes asked about, nothing else); an older server gets all six
    expect([...srv.puts].sort()).toEqual(old ? [1, 2, 3, 4, 5, 6].map((n) => `IMG_000${n}.JPG`) : ['IMG_0003.JPG', 'IMG_0005.JPG', 'IMG_0006.JPG']);
    if (!old) expect(srv.haveCalls).toEqual([{ files: [1, 2, 3, 4, 5, 6].map((n) => [`IMG_000${n}.JPG`, 4]) }]);
    expect(btn(w2, 'cut-off').exists()).toBe(false);
    expect(btn(w2, 'summary').text()).toContain('3 added, 3 already there');
    expect(srv.saved.size).toBe(6);
    expect(savedOnce()).toBe(true);
    expect(srv.tmp.size).toBe(0);
    expect(srv.batches.get('upl_2')).toMatchObject({ open: false, finished: true });
    // the run ended: nothing to tell next time
    expect(await kept()).toBeNull();
    w2.unmount();
    const w3 = await show();
    expect(btn(w3, 'cut-off').exists()).toBe(false);
    w3.unmount();
  });

  test('a run that ends (done, stopped or refused) leaves no note; OK dismisses the note', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    await btn(w, 'choose').trigger('click');
    await settle();
    await btn(w, 'upload').trigger('click');
    await settle();
    expect(btn(w, 'summary').text()).toContain('6 added');
    expect(await kept()).toBeNull();
    w.unmount();
    await markRun({ server: URL_, id: 'upl_1', camera: 'Creek crossing', total: 6, done: 6, started: 1 });
    const w2 = await show();
    await btn(w2, 'cut-off-ok').trigger('click');
    expect(btn(w2, 'cut-off').exists()).toBe(false);
    w2.unmount();
  });

  test("a note for another server, or one that can't be read, is dropped without asking any server", async () => {
    const finish = vi.fn(async () => {});
    await markRun({ server: 'https://other.example.com', id: 'upl_9', camera: 'x', total: 1, done: 0, started: 1 });
    expect(await takeCutOffRun(URL_, { finish })).toBeNull();
    expect(await kept()).toBeNull();
    await Preferences.set({ key: RUN_KEY, value: '{not json' });
    expect(await takeCutOffRun(URL_, { finish })).toBeNull();
    expect(await kept()).toBeNull();
    expect(finish).not.toHaveBeenCalled();
    // the server closed it already, or there's no signal: still told, still dropped
    await markRun({ server: URL_, id: 'upl_9', camera: 'x', total: 3, done: 1, started: 1 });
    expect(await takeCutOffRun(URL_, { finish: vi.fn(async () => Promise.reject(new Error('offline'))) })).toMatchObject({ id: 'upl_9', done: 1 });
    expect(await kept()).toBeNull();
  });
});
