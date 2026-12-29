// The Upload photos screen against a made-up server: owner only (a share key sees a note and nothing is asked of
// the server), the server's write warning shown word for word and checked before the first upload, photos sent one
// request each with the file as the body, and the summary. Ionic's page plumbing and the file picker are stubbed.
import { Preferences } from '@capacitor/preferences';
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, nextTick } from 'vue';

const dialogs = vi.hoisted(() => ({ answer: 'confirm', headers: [] as string[] }));
const picker = vi.hoisted(() => ({ files: [] as any[], gate: null as Promise<unknown> | null, fail: null as unknown }));
/** Android's own picker (PhotoPickPlugin): off unless a test turns it on; `say` is the page's progress listener. */
const droid = vi.hoisted(() => ({ on: false, say: null as null | ((p: unknown) => void), answer: null as null | (() => Promise<unknown>) }));
vi.mock('@capacitor/core', async (orig) => {
  const real: any = await orig();
  return {
    ...real,
    Capacitor: new Proxy(real.Capacitor, { get: (t, k) => (k === 'getPlatform' ? () => (droid.on ? 'android' : t.getPlatform()) : t[k]) }),
    registerPlugin: (name: string, ...rest: unknown[]) =>
      name === 'PhotoPick'
        ? { pick: () => droid.answer!(), addListener: async (_e: string, cb: (p: unknown) => void) => ((droid.say = cb), { remove: async () => {} }) }
        : real.registerPlugin(name, ...rest),
  };
});
const life = vi.hoisted(() => ({ leave: [] as (() => void)[], enter: [] as (() => void)[] }));
const awake = vi.hoisted(() => ({ log: [] as string[] }));
const uplNav = vi.hoisted(() => ({ pushed: [] as string[] }));
vi.mock('@ionic/vue', () => ({
  useIonRouter: () => ({ push: (p: string) => void uplNav.pushed.push(p), navigate: vi.fn(), back: vi.fn(), canGoBack: () => false }),
  alertController: {
    create: vi.fn(async (o: any) => {
      dialogs.headers.push(o.header);
      return { present: async () => {}, onDidDismiss: async () => ({ role: (o.buttons ?? []).length > 1 ? dialogs.answer : 'cancel' }) };
    }),
  },
  toastController: { create: vi.fn(async () => ({ present: async () => {} })) },
  actionSheetController: { create: vi.fn() },
  onIonViewWillLeave: (f: () => void) => life.leave.push(f),
  onIonViewDidEnter: (f: () => void) => life.enter.push(f),
}));
vi.mock('@capacitor-community/keep-awake', () => ({
  KeepAwake: { keepAwake: vi.fn(async () => void awake.log.push('on')), allowSleep: vi.fn(async () => void awake.log.push('off')) },
}));
vi.mock('vue-router', () => ({ useRoute: () => ({ query: {} }) }));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));
vi.mock('@capawesome/capacitor-file-picker', () => ({
  FilePicker: {
    pickFiles: vi.fn(async () => {
      if (picker.gate) await picker.gate;
      if (picker.fail) throw picker.fail;
      return { files: picker.files };
    }),
  },
}));

import { endHostSessionForTests, forecastServer, manualPairing, pair, resetLaunchStateForTests, useHostSession } from '../../src/lib/forecastServer';
import { addPhotos, resetSharedPhotosForTests, sharedPhotos } from '../../src/lib/sharedPhotos';
import { resetUploadRunForTests } from '../../src/lib/uploadRun';
import ForecastUploadPage from '../../src/views/ForecastUploadPage.vue';

const URL_ = 'https://forecast.example.com';
const WARNING = {
  version: 1,
  title: 'Read this first: the server will write to your storage',
  points: ['Uploading saves photos into your storage (the photo library on this server\'s own disk), in a folder for each camera.', 'Keep your own backup.'],
  accept: "I've read this. I have a backup, and I'm responsible for my storage and files.",
};
let calls: { method: string; path: string; body?: any; headers?: any; query?: string }[] = [];
let server: { ok: boolean; accepted: boolean; old: boolean; cameras?: { camera: string; name: string; default?: unknown }[]; patch?: number; down?: boolean; choices?: any; full?: boolean; noModels?: boolean; undated?: string[]; cutShort?: boolean; fix?: unknown; keep?: number };

beforeEach(async () => {
  await Preferences.clear();
  forecastServer.loaded = false;
  forecastServer.pairing = null;
  forecastServer.blocked = null;
  endHostSessionForTests();
  resetLaunchStateForTests();
  resetUploadRunForTests();
  calls = [];
  dialogs.headers.length = 0;
  dialogs.answer = 'confirm';
  life.leave.length = 0;
  life.enter.length = 0;
  awake.log.length = 0;
  server = { ok: true, accepted: false, old: false };
  picker.files = [
    { name: 'IMG_0001.JPG', size: 3000, mimeType: 'image/jpeg', blob: new Blob([new Uint8Array([0xff, 0xd8, 0xff, 1])]) },
    { name: 'IMG_0002.JPG', size: 3000, mimeType: 'image/jpeg', blob: new Blob([new Uint8Array([0xff, 0xd8, 0xff, 2])]) },
    { name: 'clip.MP4', size: 9000, mimeType: 'video/mp4', blob: new Blob([new Uint8Array([0])]) },
  ];
  (globalThis as any).fetch = vi.fn(async (url: string, init: any = {}) => {
    const u = new URL(url);
    const method = init.method ?? 'GET';
    if (server.down) throw new Error('unexpected end of stream on com.android.okhttp.Address@1a69a5b6');
    calls.push({ method, path: u.pathname, body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body, headers: init.headers, query: u.search });
    const res = (status: number, body: any) => ({ ok: status < 400, status, json: async () => body });
    if (u.pathname === '/api/v1/health') return res(200, { ok: true, api_version: 1 });
    const auth = init.headers?.Authorization;
    const role = auth === 'Bearer test-token' || init.headers?.['X-CheapHunter-Shell'] ? 'admin' : auth === 'Bearer chs_share' ? 'share' : null;
    if (!role) return res(401, {});
    if (u.pathname === '/api/v1/whoami') return res(200, { role, scopes: ['forecast'], properties: null, cameras: null });
    if (u.pathname.startsWith('/api/v1/admin/')) {
      if (role !== 'admin') return res(403, { detail: "this is a read-only share key: it can't do that" });
      if (server.old) return res(404, { detail: 'Not Found' });
    }
    if (u.pathname === '/web/api/admin/storage/use-library' && method === 'POST') {
      if (server.keep) return res(server.keep, { detail: "This server's photo folder can't be used: it can't be written." });
      server.ok = true;
      return res(200, {});
    }
    if (u.pathname.startsWith('/api/v1/cameras/') && method === 'PATCH') return res(server.patch ?? 200, {});
    if (u.pathname === '/api/v1/admin/uploads' && method === 'GET')
      return res(200, {
        // Save to's ?storage=: that storage's own answer
        target: (u.searchParams.get('storage') && server.choices ? server.choices.storages.find((x: any) => String(x.id) === u.searchParams.get('storage'))?.ok : server.ok)
          ? { ok: true, kind: 'library', where: "the photo library on this server's own disk", problem: null, becomes_source: false }
          : { ok: false, kind: null, where: 'Google Drive · folder Trailcams', problem: "Your photo storage (Google Drive) is connected read-only, so uploads can't be saved there. To upload, keep photos on this server instead: Settings → Photos → Keep photos on this server → Storage → Read photos from here.", fix: server.fix },
        accepted: server.accepted, accepted_at: null, warning: WARNING, reminder: 'Uploads write to this storage. Keep your own backup.',
        limits: { max_file_bytes: 64_000_000, max_files: 5000, max_batch_bytes: 50_000_000_000, types: ['image/jpeg'] },
        cameras: server.cameras ?? [{ camera: 'creek', name: 'Creek crossing' }], connections: [],
        ...(server.choices ? { choices: server.choices } : {}),
        ...(server.noModels === undefined ? {} : { detector_installed: !server.noModels }),
      });
    if (u.pathname === '/api/v1/admin/uploads' && method === 'POST') {
      const b = JSON.parse(init.body);
      if (!server.accepted && !(b.warning?.accept === true && b.warning?.version === 1)) return res(409, { detail: 'accept the warning', needs_ack: true, warning: WARNING });
      server.accepted = true;
      // the server's own rule for upload folders (imports.clean_camera), which a folder it reads can break
      if (!/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,63}$/.test(b.camera)) return res(422, { detail: 'a camera name is letters, numbers, spaces, dots, dashes or underscores (up to 64), starting with a letter or number' });
      return res(201, { id: 'upl_1', source: 'upload', state: 'copying', camera: b.camera });
    }
    if (u.pathname === '/api/v1/admin/uploads/upl_1/files' && method === 'PUT') {
      // the signal goes for good after the first photo
      if (server.down === false) server.down = true;
      if (server.full) return res(507, { detail: 'The storage is full.' });
      if (server.undated?.includes(u.searchParams.get('name')!)) return res(200, { name: 'x', result: 'failed', reason: 'no_date', message: 'The photo has no date in it.' });
      if (server.cutShort && u.searchParams.get('name') === 'IMG_0002.JPG') return res(200, { name: 'x', result: 'failed', message: 'The photo is cut short.' });
      return res(200, { name: 'x', result: 'added', saved_as: 'x' });
    }
    if (u.pathname === '/api/v1/admin/uploads/upl_1/finish') return res(200, { id: 'upl_1', state: 'done' });
    return res(404, {});
  });
});

const mounted: { unmount: () => void }[] = [];
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()));
async function show() {
  const w = mount(ForecastUploadPage);
  mounted.push(w);
  for (let i = 0; i < 8; i++) await flushPromises();
  return w;
}
const settle = async () => {
  for (let i = 0; i < 12; i++) await flushPromises();
};
const btn = (w: any, test: string) => w.find(`[data-test="${test}"]`);

describe('Upload photos screen', () => {
  test('no server paired: says so, with Connect a server (A11), not a dead end', async () => {
    const w = await show();
    expect(w.get('[data-test="not-paired"]').text()).toContain('No forecast server paired.');
    await w.get('[data-test="connect-server"]').trigger('click');
    expect(uplNav.pushed).toContain('/forecast/pair');
  });
  test('first upload: the server\'s warning word for word, checked first; each photo is its own request; the summary', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    expect(btn(w, 'where').text()).toContain("the photo library on this server's own disk");
    expect(btn(w, 'reminder').text()).toBe('Uploads write to this storage. Keep your own backup.');
    await btn(w, 'choose').trigger('click');
    await settle();
    expect(btn(w, 'picked').text()).toContain('2 photos');
    expect(btn(w, 'picked').text()).toContain("picked (6.0 KB). 1 file isn't a JPEG photo (left out: only JPEG photos are sent)");
    await btn(w, 'upload').trigger('click');
    await settle();
    const warn = btn(w, 'warning');
    expect(warn.exists()).toBe(true);
    expect(warn.find('h3').text()).toBe(WARNING.title);
    expect(warn.findAll('li').map((l: any) => l.text())).toEqual(WARNING.points);
    expect(warn.text()).toContain(WARNING.accept);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    expect(btn(w, 'upload').attributes('disabled')).toBeDefined();
    await btn(w, 'accept').setValue(true);
    await btn(w, 'upload').trigger('click');
    await settle();
    const begin = calls.find((c) => c.method === 'POST' && c.path === '/api/v1/admin/uploads')!;
    expect(begin.body).toEqual({ camera: 'creek', files: 2, bytes: 6000, warning: { accept: true, version: 1 } });
    const puts = calls.filter((c) => c.method === 'PUT');
    expect(puts.map((c) => c.query)).toEqual(['?name=IMG_0001.JPG', '?name=IMG_0002.JPG']);
    for (const p of puts) {
      expect(p.headers['Content-Type']).toBe('application/octet-stream');
      expect(p.headers.Authorization).toBe('Bearer test-token');
      expect(p.body).toBeInstanceOf(Blob);
    }
    expect(calls.some((c) => c.path === '/api/v1/admin/uploads/upl_1/finish')).toBe(true);
    expect(btn(w, 'summary').text()).toContain('2 added, 1 not a photo.');
    expect(btn(w, 'again').exists()).toBe(false);
  });

  test('accepted before: no warning, straight to uploading, a new camera by name', async () => {
    server.accepted = true;
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    expect(btn(w, 'reminder').text()).toMatch(/You accepted the warning/);
    await btn(w, 'camera').setValue('__new__');
    await btn(w, 'new-camera').setValue('../etc');
    await btn(w, 'choose').trigger('click');
    await settle();
    await btn(w, 'upload').trigger('click');
    await settle();
    expect(btn(w, 'message').text()).toMatch(/letters, numbers/);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    await btn(w, 'new-camera').setValue('North feeder');
    await btn(w, 'upload').trigger('click');
    await settle();
    expect(btn(w, 'warning').exists()).toBe(false);
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ camera: 'North feeder', files: 2, bytes: 6000 });
  });

  test('a typed new camera that is already there: asks, then adds to that camera (no second camera with the same name)', async () => {
    server.accepted = true;
    server.cameras = [{ camera: 'north_feeder', name: 'North Feeder' }, { camera: 'creek', name: 'Creek crossing' }];
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    await btn(w, 'camera').setValue('__new__');
    await btn(w, 'new-camera').setValue('north feeder');
    await btn(w, 'choose').trigger('click');
    await settle();
    dialogs.answer = 'cancel';
    await btn(w, 'upload').trigger('click');
    await settle();
    expect(dialogs.headers).toContain('That camera is already here');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    dialogs.answer = 'confirm';
    await btn(w, 'upload').trigger('click');
    await settle();
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ camera: 'north_feeder', files: 2, bytes: 6000 });
    expect((btn(w, 'camera').element as HTMLSelectElement).value).toBe('north_feeder');
  });

  test('an existing camera with an odd folder name is sent as listed, and a refusal says why in plain words', async () => {
    server.accepted = true;
    server.cameras = [{ camera: 'Ridge Cam (2)', name: 'Ridge Cam (2)' }];
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    expect((btn(w, 'camera').element as HTMLSelectElement).value).toBe('Ridge Cam (2)');
    await btn(w, 'choose').trigger('click');
    await settle();
    await btn(w, 'upload').trigger('click');
    await settle();
    // not blocked on the phone (a newer server may take it): the server is asked
    expect(calls.find((c) => c.method === 'POST')!.body.camera).toBe('Ridge Cam (2)');
    expect(btn(w, 'message').text()).toContain("Your server can't take uploads for “Ridge Cam (2)” yet");
    expect(btn(w, 'message').text()).not.toContain('HTTP 422');
  });

  test('typing the name of an existing camera with an odd folder name finds that camera (not the new-name rule)', async () => {
    server.accepted = true;
    server.cameras = [{ camera: 'Ridge Cam (2)', name: 'Ridge Cam (2)' }];
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    await btn(w, 'camera').setValue('__new__');
    await btn(w, 'new-camera').setValue('ridge cam (2)');
    await btn(w, 'choose').trigger('click');
    await settle();
    await btn(w, 'upload').trigger('click');
    await settle();
    expect(dialogs.headers).toContain('That camera is already here');
    expect(calls.find((c) => c.method === 'POST')!.body.camera).toBe('Ridge Cam (2)');
    expect(btn(w, 'message').text()).toContain("Your server can't take uploads for “Ridge Cam (2)” yet");
  });

  test('two cameras with the same name: the picker shows their folders', async () => {
    server.cameras = [{ camera: 'north_feeder', name: 'North Feeder' }, { camera: 'North Feeder', name: 'North Feeder' }];
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    expect(btn(w, 'camera').findAll('option').map((o: any) => o.text())).toEqual(['Pick a camera…', 'North Feeder (north_feeder)', 'North Feeder', 'New camera…']);
  });

  test('several cameras: none is picked for you, and Upload asks which camera rather than guessing the first', async () => {
    server.cameras = [{ camera: 'a', name: 'Brand new camera' }, { camera: 'b', name: 'Creek' }];
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    expect((btn(w, 'camera').element as HTMLSelectElement).value).toBe('');
    await btn(w, 'choose').trigger('click');
    await settle();
    const send = w.findAll('button').find((b: any) => /^Upload/.test(b.text()));
    if (send) {
      await send.trigger('click');
      await settle();
      expect(w.text()).toContain('Pick the camera these photos are from.');
    }
  });

  test('Upload with no camera picked: said at the picker, which is brought into view and marked; gone once one is picked (L9)', async () => {
    server.cameras = [{ camera: 'a', name: 'Brand new camera' }, { camera: 'b', name: 'Creek' }];
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    await btn(w, 'choose').trigger('click');
    await settle();
    const sel = btn(w, 'camera').element as HTMLSelectElement;
    const seen: unknown[] = [];
    sel.scrollIntoView = ((o: unknown) => void seen.push(o)) as any;
    const focus = vi.spyOn(sel, 'focus');
    expect(w.find('[data-test="camera-needed"]').exists()).toBe(false);
    await btn(w, 'upload').trigger('click');
    await settle();
    // the words are right under the picker (not under the Upload button, off screen from it on a short phone)
    const hint = w.get('[data-test="camera-needed"]');
    expect(hint.text()).toBe('Pick the camera these photos are from.');
    expect(sel.nextElementSibling).toBe(hint.element);
    expect(w.find('[data-test="message"]').exists()).toBe(false);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ block: 'center' });
    expect(focus).toHaveBeenCalled();
    expect(sel.classList.contains('needed')).toBe(true);
    expect(sel.getAttribute('aria-invalid')).toBe('true');
    expect(calls.filter((c) => c.method === 'POST')).toEqual([]); // nothing was sent
    // tapped again: asked again, still nothing sent
    await btn(w, 'upload').trigger('click');
    await settle();
    expect(seen).toHaveLength(2);
    // a camera picked: the hint and the mark go
    await btn(w, 'camera').setValue('b');
    await settle();
    expect(w.find('[data-test="camera-needed"]').exists()).toBe(false);
    expect(sel.classList.contains('needed')).toBe(false);
    expect(sel.getAttribute('aria-invalid')).toBeNull();
  });

  test('one camera: it is picked already', async () => {
    server.cameras = [{ camera: 'b', name: 'Creek' }];
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    expect((btn(w, 'camera').element as HTMLSelectElement).value).toBe('b');
  });

  test('the signal goes mid-upload and stays gone: the summary and "Try those again" stay on screen', async () => {
    server.accepted = true;
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    await btn(w, 'choose').trigger('click');
    await settle();
    server.down = false; // armed: down after the first photo
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await btn(w, 'upload').trigger('click');
      for (let i = 0; i < 10; i++) {
        await vi.advanceTimersByTimeAsync(10_000);
        await settle();
      }
    } finally {
      vi.useRealTimers();
    }
    expect(btn(w, 'load-error').exists()).toBe(false);
    expect(btn(w, 'summary').text()).toContain('1 added');
    expect(btn(w, 'again').exists()).toBe(true);
  });

  test.each([[undefined, /being checked for animals now/], [false, /being checked for animals now/], [true, /saved\. They wait in line until the animal models are downloaded/]])(
    'what happens next, with the animal models missing: %s',
    async (noModels, words) => {
      Object.assign(server, { accepted: true, noModels });
      await pair(manualPairing(URL_, 'test-token'));
      const w = await show();
      await btn(w, 'choose').trigger('click');
      await settle();
      await btn(w, 'upload').trigger('click');
      await settle();
      expect(btn(w, 'next').text()).toMatch(words);
      expect(btn(w, 'why').exists()).toBe(false);
    },
  );

  test('a photo that failed is named, with the reason', async () => {
    Object.assign(server, { accepted: true, cutShort: true });
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    await btn(w, 'choose').trigger('click');
    await settle();
    await btn(w, 'upload').trigger('click');
    await settle();
    expect(w.findAll('[data-test="why"]').map((x: any) => x.text())).toEqual(['IMG_0002.JPG: The photo is cut short.']);
    expect(btn(w, 'again').text()).toBe('Try it again');
  });

  test('photos without a date are listed by name, with why, and nothing to try again', async () => {
    Object.assign(server, { accepted: true, undated: ['IMG_0002.JPG'] });
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    await btn(w, 'choose').trigger('click');
    await settle();
    await btn(w, 'upload').trigger('click');
    await settle();
    expect(btn(w, 'summary').text()).toContain('1 without a date');
    expect(btn(w, 'undated').text()).toMatch(/^This photo has no date in it, so it wasn’t saved:.*IMG_0002\.JPG.*pick the one from the camera’s card\.$/s);
    expect(btn(w, 'why').exists()).toBe(false);
    expect(btn(w, 'again').exists()).toBe(false);
  });

  test('read-only storage: the plain reason, and no way to pick photos', async () => {
    server.ok = false;
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    expect(btn(w, 'problem').text()).toMatch(/read-only, so uploads can't be saved there/);
    expect(btn(w, 'choose').exists()).toBe(false);
    // an older server offers no way out: the button opens its settings, not a dead end
    expect(btn(w, 'keep-here').exists()).toBe(false);
    expect(btn(w, 'problem').text()).toContain('Server settings → Photos');
    expect(btn(w, 'photo-settings').text()).toBe('Open Server settings');
  });
  const FIX = { kind: 'use_library', message: 'Your photos live in a folder this server can only read. To add photos from this computer, the server needs its own place to keep them.', button: 'Keep uploads on this server' };
  test('a folder the server can only read: one tap keeps uploads on the server, then the photos can be picked', async () => {
    Object.assign(server, { ok: false, fix: FIX });
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    expect(btn(w, 'read-only').text()).toContain(FIX.message);
    expect(btn(w, 'read-only').text()).not.toMatch(/→/);
    await btn(w, 'keep-here').trigger('click');
    await settle();
    expect(calls.filter((c) => c.path.endsWith('/use-library'))).toEqual([expect.objectContaining({ method: 'POST', body: {} })]);
    expect(btn(w, 'fixed').text()).toContain('Uploads are kept on this server now');
    expect(btn(w, 'choose').exists()).toBe(true);
  });
  test.each([
    [403, /Ask the server's owner.*Settings, then Photos/],
    [404, /update it, or use its Settings/],
    [500, /nothing was changed.*can't be written/],
  ])('keeping uploads there refused (%i): plain words, and Try again', async (status, said) => {
    Object.assign(server, { ok: false, fix: FIX, keep: status });
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    await btn(w, 'keep-here').trigger('click');
    await settle();
    expect(btn(w, 'fix-error').text()).toMatch(said);
    expect(btn(w, 'keep-here').text()).toBe('Try again');
    server.keep = 0;
    await btn(w, 'keep-here').trigger('click');
    await settle();
    expect(btn(w, 'choose').exists()).toBe(true);
  });
  test('on the server’s own pages the reason and the button name Settings › Photos & storage', async () => {
    server.ok = false;
    useHostSession({ url: URL_, token: '', role: 'admin', pairedAt: 1 } as any);
    const w = await show();
    expect(btn(w, 'problem').text()).toContain('Settings › Photos & storage › Keep uploads on this server');
    expect(btn(w, 'problem').text()).not.toContain('→');
    await btn(w, 'photo-settings').trigger('click');
    expect(uplNav.pushed).toContain('/settings/photos');
  });

  test('a share key: a note, and nothing is asked of the server', async () => {
    await pair(manualPairing(URL_, 'chs_share'));
    const w = await show();
    expect(btn(w, 'not-admin').text()).toMatch(/Only the server's owner can upload photos.*Ask the server's owner/);
    expect(btn(w, 'choose').exists()).toBe(false);
    expect(calls.filter((c) => c.path.includes('/admin/'))).toEqual([]);
  });

  test('the screen open (kept by the app) while the pairing changes: it asks the new server, never stays on "Asking"', async () => {
    await pair(manualPairing(URL_, 'chs_share'));
    const w = await show();
    expect(btn(w, 'not-admin').exists()).toBe(true);
    await pair(manualPairing(URL_, 'test-token'));
    await settle();
    expect(btn(w, 'not-admin').exists()).toBe(false);
    expect(btn(w, 'where').text()).toContain("the photo library on this server's own disk");
    expect(calls.filter((c) => c.method === 'GET' && c.path === '/api/v1/admin/uploads').length).toBe(1);
  });

  test('the note says how photos travel: encrypted over https, or plainly over http when that was agreed', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    let w = await show();
    expect(URL_.startsWith('https:')).toBe(true);
    expect(btn(w, 'foot').text()).toContain('over its encrypted connection (https)');
    expect(btn(w, 'foot').text()).not.toMatch(/plain http/);
    w.unmount();
    mounted.length = 0;
    forecastServer.pairing = { ...forecastServer.pairing!, url: 'http://forecast.example.com:8080' };
    w = await show();
    expect(btn(w, 'foot').text()).toContain("over plain http, which isn't encrypted (you agreed to it)");
    expect(btn(w, 'foot').text()).not.toMatch(/encrypted connection/);
  });

  test('an older server: asks to update it', async () => {
    server.old = true;
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    expect(btn(w, 'load-error').text()).toContain("Your server doesn't support uploads yet: update it.");
  });
  test("Android's Files picker, not the photo picker: real names, several at once, only JPEGs sent", async () => {
    const { FilePicker } = await import('@capawesome/capacitor-file-picker');
    server.accepted = true;
    picker.files = [
      { name: 'DSCF0042.JPG', size: 3000, mimeType: 'image/jpeg', blob: new Blob([new Uint8Array([0xff, 0xd8, 0xff, 1])]) },
      { name: 'IMG_0007.jpeg', size: 3000, mimeType: 'application/octet-stream', blob: new Blob([new Uint8Array([0xff, 0xd8, 0xff, 2])]) },
      { name: 'notes.txt', size: 10, mimeType: 'text/plain', blob: new Blob(['x']) },
      { name: 'IMG_0008.MOV', size: 10, mimeType: 'video/quicktime', blob: new Blob(['x']) },
    ];
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    await btn(w, 'choose').trigger('click');
    await settle();
    const opts = (FilePicker.pickFiles as any).mock.calls.at(-1)[0];
    expect(opts.limit).toBe(0); // several at once
    expect(opts.types).toContain('image/jpeg');
    // one type that isn't a picture: Android opens its Files picker, which keeps the camera's own file names
    expect(opts.types.some((t: string) => !t.startsWith('image/') && !t.startsWith('video/'))).toBe(true);
    expect(btn(w, 'pick-hint').text()).toMatch(/camera folder: open the folder \(often called DCIM\), then tap ⋮ and Select all/);
    // no touch-and-hold lesson; the button itself says several are fine (A22)
    expect(btn(w, 'pick-hint').text()).not.toMatch(/touch and hold/i);
    expect(btn(w, 'choose').text()).toBe('Choose photos (one or many)');
    expect(btn(w, 'picked').text()).toContain('2 photos');
    expect(btn(w, 'picked').text()).toContain("2 files aren't JPEG photos (left out: only JPEG photos are sent)");
    await btn(w, 'upload').trigger('click');
    await settle();
    expect(calls.filter((c) => c.method === 'PUT').map((c) => c.query)).toEqual(['?name=DSCF0042.JPG', '?name=IMG_0007.jpeg']);
  });

  test('the screen stays on only while photos upload: on before the first photo, off when it ends', async () => {
    server.accepted = true;
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    await btn(w, 'choose').trigger('click');
    await settle();
    expect(awake.log).toEqual([]);
    const at: string[] = [];
    const f = (globalThis as any).fetch;
    (globalThis as any).fetch = vi.fn(async (url: string, init: any = {}) => {
      if (init.method === 'PUT') at.push(awake.log.at(-1) ?? 'none');
      return f(url, init);
    });
    await btn(w, 'upload').trigger('click');
    await settle();
    expect(at).toEqual(['on', 'on']);
    expect(awake.log).toEqual(['on', 'off']);
    expect(btn(w, 'summary').text()).toContain('2 added');
  });

  test('the screen may sleep again when the upload fails, and when the screen is left mid-upload', async () => {
    server.accepted = true;
    server.full = true;
    await pair(manualPairing(URL_, 'test-token'));
    let w = await show();
    await btn(w, 'choose').trigger('click');
    await settle();
    await btn(w, 'upload').trigger('click');
    await settle();
    expect(btn(w, 'fatal').text()).toContain('The storage is full.');
    expect(awake.log).toEqual(['on', 'off']);

    // left mid-upload (another tab), then back, then the screen closed
    server.full = false;
    awake.log.length = 0;
    let release!: () => void;
    const hold = new Promise<void>((r) => (release = r));
    const f = (globalThis as any).fetch;
    (globalThis as any).fetch = vi.fn(async (url: string, init: any = {}) => {
      if (init.method === 'PUT') await hold;
      return f(url, init);
    });
    w.unmount();
    mounted.length = 0;
    life.leave.length = 0;
    life.enter.length = 0;
    w = await show();
    await btn(w, 'choose').trigger('click');
    await settle();
    await btn(w, 'upload').trigger('click');
    await settle();
    expect(btn(w, 'running').exists()).toBe(true);
    expect(awake.log).toEqual(['on']);
    life.leave.forEach((x) => x());
    await settle();
    expect(awake.log).toEqual(['on', 'off']);
    life.enter.forEach((x) => x());
    await settle();
    expect(awake.log).toEqual(['on', 'off', 'on']);
    w.unmount();
    mounted.length = 0;
    await settle();
    expect(awake.log).toEqual(['on', 'off', 'on', 'off']);
    release();
    await settle();
    expect(awake.log.at(-1)).toBe('off');
  });

  test('Stop: the screen may sleep again', async () => {
    server.accepted = true;
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    await btn(w, 'choose').trigger('click');
    await settle();
    let release!: () => void;
    const hold = new Promise<void>((r) => (release = r));
    const f = (globalThis as any).fetch;
    (globalThis as any).fetch = vi.fn(async (url: string, init: any = {}) => {
      if (init.method === 'PUT') await hold;
      if (url.endsWith('/cancel')) return { ok: true, status: 200, json: async () => ({ state: 'cancelled' }) };
      return f(url, init);
    });
    await btn(w, 'upload').trigger('click');
    await settle();
    expect(awake.log).toEqual(['on']);
    await btn(w, 'stop').trigger('click');
    await settle();
    release();
    await settle();
    expect(btn(w, 'summary').exists()).toBe(true);
    expect(awake.log).toEqual(['on', 'off']);
  });

  const CHOICES = {
    storages: [
      { id: 1, short: 'This server', where: 'On this server', name: 'Photo library', default: true, ok: true, problem: null },
      { id: 2, short: 'NAS', where: 'On your NAS (SMB)', name: 'SMB', default: false, ok: true, problem: null },
      { id: 3, short: 'Drive', where: 'On Google Drive', name: 'Google Drive', default: false, ok: false, problem: 'read-only' },
    ],
    camera_storage: { creek: 1 },
    default: 1,
  };

  test('Save to: several storages can take uploads; named like the web page, the default picked, the choice sent', async () => {
    server.accepted = true;
    server.choices = CHOICES;
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    const sel = btn(w, 'save-to');
    expect(sel.findAll('option').map((o: any) => o.text())).toEqual([
      'On this server (default storage)',
      'On your NAS (SMB)',
      "On Google Drive: can't take uploads",
    ]);
    expect((sel.element as HTMLSelectElement).value).toBe('1');
    expect(sel.findAll('option')[2].attributes('disabled')).toBeDefined();
    await sel.setValue('2');
    await settle();
    expect(calls.filter((c) => c.method === 'GET' && c.path === '/api/v1/admin/uploads').at(-1)!.query).toBe('?storage=2');
    await btn(w, 'choose').trigger('click');
    await settle();
    await btn(w, 'upload').trigger('click');
    await settle();
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ camera: 'creek', files: 2, bytes: 6000, storage: 2 });
  });

  test('Save to: the default storage sends no storage (as before), and follows a camera already on another storage', async () => {
    server.accepted = true;
    server.choices = { ...CHOICES, camera_storage: { creek: 1, ridge: 2 } };
    server.cameras = [{ camera: 'creek', name: 'Creek crossing' }, { camera: 'ridge', name: 'Ridge' }];
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    await btn(w, 'camera').setValue('ridge');
    await settle();
    expect((btn(w, 'save-to').element as HTMLSelectElement).value).toBe('2');
    await btn(w, 'camera').setValue('creek');
    await settle();
    expect((btn(w, 'save-to').element as HTMLSelectElement).value).toBe('1');
    await btn(w, 'choose').trigger('click');
    await settle();
    await btn(w, 'upload').trigger('click');
    await settle();
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ camera: 'creek', files: 2, bytes: 6000 });
  });

  test("the default storage can't take uploads but one other can: that one is used (no Save to to pick it from)", async () => {
    server.accepted = true;
    server.ok = false;
    server.choices = {
      storages: [
        { id: 1, short: 'Folder', where: 'On this server', name: 'Folder', default: true, ok: false, problem: 'read-only folder' },
        { id: 2, short: 'This server', where: 'On this server', name: 'Photo library', default: false, ok: true, problem: null },
      ],
      camera_storage: {},
      default: 1,
    };
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    expect(btn(w, 'problem').exists()).toBe(false);
    expect(btn(w, 'save-to').exists()).toBe(false);
    expect(btn(w, 'where').text()).toContain('photo library');
    await btn(w, 'choose').trigger('click');
    await settle();
    await btn(w, 'upload').trigger('click');
    await settle();
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ camera: 'creek', files: 2, bytes: 6000, storage: 2 });
  });

  test('Save to: hidden with one storage that can take uploads, or from a server without choices', async () => {
    server.choices = { ...CHOICES, storages: [CHOICES.storages[0], CHOICES.storages[2]] };
    await pair(manualPairing(URL_, 'test-token'));
    let w = await show();
    expect(btn(w, 'save-to').exists()).toBe(false);
    expect(btn(w, 'where').exists()).toBe(true);
    w.unmount();
    mounted.length = 0;
    server.choices = undefined;
    w = await show();
    expect(btn(w, 'save-to').exists()).toBe(false);
  });
});

describe('Choose photos: the press shows at once, one picker, and it always lets go (reported from a phone)', () => {
  const hide = (state: 'hidden' | 'visible') => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    document.dispatchEvent(new Event('visibilitychange'));
  };
  let open!: () => void;
  beforeEach(async () => {
    const { resetSystemScreenForTests } = await import('../../src/lib/platform/systemScreen');
    resetSystemScreenForTests();
    picker.gate = new Promise<void>((ok) => (open = ok));
    picker.fail = null;
    hide('visible');
  });
  afterEach(() => {
    picker.gate = null;
    picker.fail = null;
    hide('visible');
  });
  const pickerCalls = async () => ((await import('@capawesome/capacitor-file-picker')).FilePicker.pickFiles as any).mock.calls.length;

  test('the spinner is on the button in the same tick as the tap; taps meanwhile open no second picker', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    const before = await pickerCalls();
    const b = btn(w, 'choose');
    void b.trigger('click');
    await nextTick();
    expect(b.find('.spinner').exists()).toBe(true); // before the picker was even asked for
    expect(b.attributes('disabled')).toBeDefined();
    void b.trigger('click');
    void b.trigger('click');
    b.element.dispatchEvent(new Event('click')); // a tap that got past "disabled"
    await settle();
    expect((await pickerCalls()) - before).toBe(1);
    // the picker is on screen: the spinner stops, the button still takes no tap
    hide('hidden');
    await nextTick();
    expect(b.find('.spinner').exists()).toBe(false);
    expect(b.attributes('disabled')).toBeDefined();
    // back with the selection being read: a line says so
    hide('visible');
    await nextTick();
    expect(btn(w, 'reading').text()).toContain('Reading your selection');
    open();
    await settle();
    expect(btn(w, 'reading').exists()).toBe(false);
    expect(b.attributes('disabled')).toBeUndefined();
    expect(btn(w, 'picked').text()).toContain('2 photos');
  });

  test.each([
    ['canceled', new Error('pickFiles canceled.'), null],
    ['an error', new Error('boom'), 'boom'],
    ['permission refused', new Error('Permission denied'), 'Permission denied'],
    ['junk thrown', undefined, ''],
  ])('%s: the button is free again, and only a real problem is told', async (_n, err, words) => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    picker.fail = err ?? { toString: () => 'x' };
    const b = btn(w, 'choose');
    await b.trigger('click');
    hide('hidden');
    hide('visible');
    open();
    await settle();
    expect(b.find('.spinner').exists()).toBe(false);
    expect(b.attributes('disabled')).toBeUndefined();
    expect(btn(w, 'reading').exists()).toBe(false);
    if (words === null) expect(btn(w, 'message').exists()).toBe(false);
    else if (words) expect(btn(w, 'message').text()).toContain(words);
    expect(w.text()).not.toMatch(/undefined|\[object Object\]/);
    // and it works again
    picker.fail = null;
    picker.gate = null;
    await b.trigger('click');
    await settle();
    expect(btn(w, 'picked').text()).toContain('2 photos');
  });

  test('Android, a whole card picked: "Reading your selection: 120 of 900 photos" with a bar while it is read; junk progress changes nothing', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    droid.on = true;
    onTestFinished(() => void (droid.on = false));
    let done!: (v: unknown) => void;
    droid.answer = () => new Promise((ok) => (done = ok));
    const b = btn(w, 'choose');
    await b.trigger('click');
    await settle();
    hide('hidden'); // the picker is up
    hide('visible'); // back: the selection is being read
    await nextTick();
    expect(btn(w, 'reading').text()).toBe('Reading your selection…'); // before the phone has said how far
    droid.say!({ done: 120, total: 900 });
    await nextTick();
    expect(btn(w, 'reading').text()).toContain('Reading your selection: 120 of 900 photos…');
    const bar = btn(w, 'reading').get('[role="progressbar"]');
    expect(bar.attributes('aria-valuenow')).toBe('13');
    for (const junk of [null, 'x', { done: 'a', total: 900 }, { done: 1000, total: 900 }, { done: -1, total: 900 }, { done: 1, total: 0 }, {}]) droid.say!(junk);
    await nextTick();
    expect(btn(w, 'reading').text()).toContain('120 of 900');
    expect(w.text()).not.toMatch(/NaN|undefined|Infinity/);
    expect(b.attributes('disabled')).toBeDefined(); // no second picker while it reads
    droid.say!({ done: 900, total: 900 });
    done({ files: [{ name: 'IMG_0001.JPG', size: 2048, mimeType: 'image/jpeg', path: 'content://media/1' }, { name: 'notes.txt', size: 5, mimeType: 'text/plain', path: 'content://media/2' }, null, { name: '' }] });
    await settle();
    expect(btn(w, 'reading').exists()).toBe(false);
    expect(btn(w, 'picked').text()).toContain('1 photo');
    expect(b.attributes('disabled')).toBeUndefined();
  });
});
describe('the default camera', () => {
  const start = async (cameras: any[]) => {
    server.cameras = cameras;
    await pair(manualPairing(URL_, 'test-token'));
    const w = mount(ForecastUploadPage);
    for (let i = 0; i < 6; i++) await flushPromises();
    return w;
  };
  const value = (w: any) => (w.get('[data-test="camera"]').element as HTMLSelectElement).value;
  const A = { camera: 'creek', name: 'Creek crossing' };
  const B = { camera: 'ridge', name: 'Ridge' };

  test('starts on it, tagged; another one picked can become the default, shown at once', async () => {
    const w = await start([{ ...A, default: false }, { ...B, default: true }]);
    expect(value(w)).toBe('ridge');
    expect(w.get('option[value="ridge"]').text()).toBe('Ridge · Default');
    expect(w.find('[data-test="make-default"]').exists()).toBe(false);
    await w.get('[data-test="camera"]').setValue('creek');
    await w.get('[data-test="make-default"]').trigger('click');
    await flushPromises();
    expect(calls.filter((c) => c.method === 'PATCH')).toMatchObject([{ path: '/api/v1/cameras/creek', body: { default: true } }]);
    expect(w.get('option[value="creek"]').text()).toBe('Creek crossing · Default');
    expect(w.get('option[value="ridge"]').text()).toBe('Ridge');
    expect(w.find('[data-test="make-default"]').exists()).toBe(false);
    w.unmount();
  });

  test('not saved: the tag goes back and it says why', async () => {
    const w = await start([{ ...A, default: false }, { ...B, default: true }]);
    await w.get('[data-test="camera"]').setValue('creek');
    server.patch = 500;
    await w.get('[data-test="make-default"]').trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    expect(w.get('option[value="ridge"]').text()).toBe('Ridge · Default');
    expect(w.get('[data-test="default-error"]').text()).toContain('Not saved as the default.');
    expect(value(w)).toBe('creek');
    w.unmount();
  });

  test('a camera already picked stays, also after an upload asks the server again', async () => {
    server.accepted = true;
    const w = await start([{ ...A, default: false }, { ...B, default: true }]);
    await w.get('[data-test="camera"]').setValue('creek');
    await w.get('[data-test="choose"]').trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    await w.get('[data-test="upload"]').trigger('click');
    await vi.waitFor(() => expect(w.find('[data-test="summary"]').exists()).toBe(true));
    await flushPromises();
    expect(calls.find((c) => c.method === 'POST' && c.path === '/api/v1/admin/uploads')!.body.camera).toBe('creek');
    expect(value(w)).toBe('creek');
    w.unmount();
  });

  test.each([['an older server', [A, B]], ['junk', [{ ...A, default: 'yes' }, { ...B, default: 1 }]]])('%s: none picked, nothing offered', async (_n, cams) => {
    const w = await start(cams);
    expect(value(w)).toBe('');
    await w.get('[data-test="camera"]').setValue('ridge');
    expect(w.find('[data-test="make-default"]').exists()).toBe(false);
    w.unmount();
  });

  test('one camera only: that one, with nothing to offer', async () => {
    const w = await start([{ ...A, default: false }]);
    expect(value(w)).toBe('creek');
    expect(w.find('[data-test="make-default"]').exists()).toBe(false);
    w.unmount();
  });
});

describe('photos shared from another app', () => {
  const P = (n: number, extra = {}) => ({ name: `CAM_${n}.JPG`, size: 1000 + n, mimeType: 'image/jpeg', blob: new Blob([new Uint8Array([0xff, 0xd8, 0xff, n])]), path: undefined, ...extra });
  const share = (files: any[], more = {}) => Object.assign(sharedPhotos.waiting, { files: addPhotos(sharedPhotos.waiting.files, files).list, ...more });
  beforeEach(() => {
    resetSharedPhotosForTests();
    server.accepted = true;
  });
  const open = async () => {
    await pair(manualPairing(URL_, 'test-token'));
    return show();
  };

  test('are on the list, the camera picked, nothing sent until Upload; then sent like picked ones', async () => {
    server.cameras = [{ camera: 'creek', name: 'Creek crossing' }, { camera: 'ridge', name: 'Ridge', default: true }];
    share([P(1), P(2)]);
    const w = await open();
    expect(btn(w, 'shared-added').text()).toContain('2 photos added');
    expect(btn(w, 'picked').text()).toContain('2 photos');
    expect((btn(w, 'camera').element as HTMLSelectElement).value).toBe('ridge');
    expect(calls.some((c) => c.method !== 'GET')).toBe(false);
    await btn(w, 'upload').trigger('click');
    await settle();
    expect(calls.filter((c) => c.method === 'PUT').map((c) => c.query)).toEqual(['?name=CAM_1.JPG', '?name=CAM_2.JPG']);
    expect(btn(w, 'shared-in').exists()).toBe(false);
  });

  test('are added to what was picked, no photo twice, and Choose photos then adds too; Clear the list empties it', async () => {
    const w = await open();
    await btn(w, 'choose').trigger('click');
    await settle();
    share([P(1), { ...P(9), name: 'IMG_0001.JPG', size: 3000 }]);
    await settle();
    expect(btn(w, 'picked').text()).toContain('3 photos');
    await btn(w, 'choose').trigger('click');
    await settle();
    expect(btn(w, 'picked').text()).toContain('3 photos');
    share([P(1)]);
    await settle();
    expect(btn(w, 'picked').text()).toContain('3 photos');
    await btn(w, 'clear-picked').trigger('click');
    expect(btn(w, 'picked').exists()).toBe(false);
    expect(btn(w, 'shared-in').exists()).toBe(false);
  });

  test('during an upload they wait, and go on the list when it ends', async () => {
    const w = await open();
    await btn(w, 'choose').trigger('click');
    await settle();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const real = globalThis.fetch;
    (globalThis as any).fetch = async (u: string, i: any) => (i?.method === 'PUT' && (await gate), real(u, i));
    await btn(w, 'upload').trigger('click');
    await settle();
    share([P(1)]);
    await settle();
    expect(btn(w, 'shared-waiting').text()).toContain('1 photo you just shared is next');
    expect(btn(w, 'picked').exists()).toBe(false);
    release();
    await settle();
    await settle();
    expect(btn(w, 'summary').text()).toContain('2 added');
    expect(btn(w, 'picked').text()).toContain('1 photo');
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(2);
  });

  test('no server: says how many are ready with Connect a server, and they are there once one is connected', async () => {
    share([P(1), P(2), P(3)]);
    const w = await show();
    expect(btn(w, 'shared-waiting').text()).toContain('3 photos ready to upload');
    expect(btn(w, 'connect-server').exists()).toBe(true);
    await pair(manualPairing(URL_, 'test-token'));
    await settle();
    expect(btn(w, 'shared-waiting').exists()).toBe(false);
    expect(btn(w, 'picked').text()).toContain('3 photos');
  });

  test("a share key: says it can't upload, with the way to connect the admin key; the server is asked nothing", async () => {
    share([P(1)]);
    await pair(manualPairing(URL_, 'chs_share'));
    calls = [];
    const w = await show();
    expect(btn(w, 'shared-waiting').text()).toContain('can’t upload');
    await btn(w, 'connect-admin').trigger('click');
    expect(uplNav.pushed.at(-1)).toBe('/forecast/pair');
    expect(calls.some((c) => c.path.includes('/admin/'))).toBe(false);
  });

  test('photos without a date are said before sending, and can be left out', async () => {
    share([P(1), P(2, { noDate: true }), P(3, { noDate: true })]);
    const w = await open();
    expect(btn(w, 'shared-undated').text()).toMatch(/^2 photos have no date inside, so your server won’t save them/);
    expect(btn(w, 'shared-choose').exists()).toBe(true);
    await btn(w, 'leave-undated').trigger('click');
    expect(btn(w, 'picked').text()).toContain('1 photo');
    expect(btn(w, 'shared-undated').exists()).toBe(false);
    expect(btn(w, 'shared-added').text()).toContain('1 photo added');
  });

  test.each([
    [{ unreadable: 2 }, [], 'shared-unreadable', '2 photos couldn’t be read'],
    [{ tooMany: 2300, max: 2000 }, [], 'shared-too-many', '2,300 photos in one share, and 2,000 is the most'],
    [{}, [{ name: 'clip.mp4', size: 5, mimeType: 'video/mp4', path: 'content://v' }], 'shared-in', 'No photos to upload in what you shared'],
  ])('%j says so, with Choose photos', async (more, files, where, words) => {
    share(files as any[], more);
    const w = await open();
    expect(btn(w, where).text()).toContain(words);
    expect(btn(w, 'shared-choose').exists()).toBe(true);
    expect(btn(w, 'upload').exists()).toBe(false);
  });

  test('a mixed share keeps the JPEGs and says what was left out', async () => {
    share([P(1), { name: 'clip.mp4', size: 5, mimeType: 'video/mp4', path: 'content://v' }]);
    const w = await open();
    expect(btn(w, 'picked').text()).toMatch(/1 photo picked.*1 file isn't a JPEG photo/);
  });
});
