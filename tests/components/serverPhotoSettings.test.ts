// The server shell's Photos settings (places for photos, adding one, folders and cameras) against a fake server:
// fetch is faked, every host, link, key and password here is made up, and no sign-in page is ever opened.
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

const nav = vi.hoisted(() => ({ push: vi.fn(), back: vi.fn(), navigate: vi.fn(), query: {} as Record<string, unknown> }));
vi.mock('@ionic/vue', () => ({ onIonViewWillEnter: (f: () => void) => onMounted(f), onIonViewDidLeave: () => {}, useIonRouter: () => nav }));
vi.mock('vue-router', () => ({ useRoute: () => ({ query: nav.query }) }));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title', 'onBack'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));

import { SERVER_SECTIONS } from '../../src/server/nav';
import { choiceGroups, driveLines, firstCamera, folderPicks, formValues, gb, lookedLine, NEW_CAMERA, normalizeEdit, normalizeFolders, normalizeKeeping, normalizeLink, normalizeListing, normalizeSources, normalizeTest, PHOTO_ROUTES, plainHost, specFor, storageLine } from '../../src/server/photos';
import FoldersPage from '../../src/server/views/FoldersPage.vue';
import PhotoAddPage from '../../src/server/views/PhotoAddPage.vue';
import PhotoSettingsPage from '../../src/server/views/PhotoSettingsPage.vue';

type Call = { method: string; path: string; query: string; body: any };
let calls: Call[] = [];
let answer: (c: Call) => { status?: number; body?: unknown } | undefined;
const opened = vi.fn();

const SOURCES = {
  current_text: 'Photos folder',
  local_base: '/srv/photos',
  storages: [
    { id: 1, name: 'Photos folder', where: 'This server', default: true, enabled: true, state: 'ok', photos: 1200, writable: true, spec: 'local:/srv/photos' },
    { id: 2, name: 'Old drive', where: 'cloud', default: false, enabled: false, state: 'ok', photos: 40, spec: 'rclone:nas:cams' },
  ],
  remotes: [{ name: 'nas', label: 'Home NAS', edit: 'form', connected: true }],
  groups: ['Your own server', 'Cloud'],
  choices: [
    { key: 'sftp', kind: 'form', label: 'SFTP server', blurb: 'A NAS or computer', group: 'Your own server' },
    { key: 'webdav', kind: 'form', label: 'WebDAV', blurb: '', group: 'Your own server' },
    { key: 'drive', kind: 'oauth', label: 'Example Drive', blurb: 'Sign in on its page', group: 'Cloud' },
  ],
  providers: {
    sftp: { label: 'SFTP server', hostkey: true, fields: [{ name: 'host', label: 'Address', required: true }, { name: 'port', label: 'Port', default: '22' }, { name: 'pass', label: 'Password', kind: 'password' }] },
    webdav: { label: 'WebDAV', plain: 'webdav', fields: [{ name: 'url', label: 'Address', required: true }, { name: 'pass', label: 'Password', kind: 'password' }] },
  },
  revoke: { drive: 'You can take the access away in your account’s security settings.' },
  disclaimer: { version: 3, title: 'Before you connect a share link', points: ['Only use a link to your own photos.', 'Check your state’s rules.'], accept: 'I understand' },
};
const KEEPING = {
  drive: { present: true, health: 'ok', where_free_bytes: 32e9, uses_library: false },
  sftp: { enabled: true, running: true, port: 2222, user: 'camera', has_password: false, keys: [{ fingerprint: 'SHA256:madeupkey', type: 'ssh-ed25519', comment: 'cam' }], fingerprint: 'SHA256:madeupserver' },
  sd: { enabled: false, supported: false, reason: 'SD-card import needs the full install.', cards: [] },
};
const FOLDERS = {
  storages: [{ id: 1, name: 'Photos folder', folders: [
    { folder: 'creek', name: 'creek', photos: 800, read: true, camera: 'cam-a', camera_exists: true },
    { folder: 'new stand', name: 'new stand', photos: 12, read: false, camera: '', camera_exists: false, new_camera_name: 'New stand' },
  ] }],
  cameras: [{ camera: 'cam-a', name: 'Creek crossing' }, { camera: 'cam-b', name: 'Ridge' }],
};

beforeEach(() => {
  calls = [];
  answer = () => undefined;
  nav.query = {};
  for (const f of [nav.push, nav.back, nav.navigate, opened]) f.mockClear();
  vi.stubGlobal('open', opened);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const u = new URL(url, 'http://shell.test');
      let body: any = init.body;
      if (typeof body === 'string') body = JSON.parse(body);
      const c = { method: init.method ?? 'GET', path: u.pathname.replace('/web/api/admin', ''), query: u.search, body };
      calls.push(c);
      const a = answer(c);
      let out: unknown = a?.body;
      if (!a) {
        if (c.path === '/sources') out = SOURCES;
        else if (c.path === '/storage') out = KEEPING;
        else if (c.path === '/folders') out = c.method === 'POST' ? { overview: FOLDERS } : FOLDERS;
        else out = { ok: true };
      }
      return new Response(JSON.stringify(out ?? {}), { status: a?.status ?? 200, headers: { 'Content-Type': 'application/json' } });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());
const of = (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path);
const JUNK = [undefined, null, 'x', 4, [], {}, { storages: 'no', remotes: 7, choices: [null, 3], providers: [] }];

describe('the pure parts', () => {
  test.each(JUNK)('junk sources %j: empty lists, no crash', (raw) => {
    const s = normalizeSources(raw);
    expect([s.storages, s.remotes, s.choices]).toEqual([[], [], []]);
    expect(s.disclaimer).toBeNull();
    expect(choiceGroups(s)).toEqual([]);
  });
  test('sources: storages without an id and fields with odd names are dropped', () => {
    const s = normalizeSources({ ...SOURCES, storages: [{ id: 0 }, { id: 'x' }, { id: 5 }], providers: { p: { fields: [{ name: '<b>' }, { name: 'ok' }, null] } } });
    expect(s.storages.map((x) => x.id)).toEqual([5]);
    expect(s.providers.p.fields.map((f) => f.name)).toEqual(['ok']);
    expect(choiceGroups(normalizeSources(SOURCES)).map((g) => [g.group, g.choices.length])).toEqual([['Your own server', 2], ['Cloud', 1]]);
  });
  test('a storage line names the count, a stop and a problem', () => {
    const [a, b] = normalizeSources(SOURCES).storages;
    expect(storageLine(a)).toBe('1,200 photos · default storage');
    expect(storageLine(b)).toBe('Not read now');
    expect(storageLine({ ...a, ok: false, error: '' })).toBe('Can’t be reached right now');
  });
  test('a form: the first missing answer is named; passwords keep their spaces; an http address is spotted', () => {
    const p = normalizeSources(SOURCES).providers.sftp;
    expect(formValues(p, {})).toEqual({ problem: 'Fill in “Address”.' });
    expect(formValues(p, { host: ' nas.example ', pass: ' a b ' })).toEqual({ fields: { host: 'nas.example', port: '', pass: ' a b ' } });
    expect(formValues(p, { host: 'x'.repeat(20001) })).toEqual({ problem: '“Address” is too long.' });
    expect([plainHost({ url: 'http://nas.example/dav' }), plainHost({ url: 'https://nas.example' }), plainHost({}), plainHost({ url: 'http://' })]).toEqual(['nas.example', null, null, '']);
  });
  test.each(JUNK)('junk listing, test, link, folders and storage %j', (raw) => {
    expect(normalizeListing(raw)).toEqual({ path: '', dirs: [], photos: 0 });
    expect(normalizeTest(raw).ok).toBe(false);
    expect(lookedLine(normalizeTest(raw))).toBe('No photos found in this folder or the folders inside it.');
    expect(normalizeLink(raw).ok).toBe(false);
    expect(normalizeFolders(raw)).toEqual({ storages: [], cameras: [], note: '', waiting: '', fingerprints: null });
    const k = normalizeKeeping(raw);
    expect([k.free, k.sftp.enabled, k.sftp.port, k.sftp.keys, k.sd.supported, k.sd.cards]).toEqual([0, false, 0, [], false, []]);
  });
  test('what was found, the spec that is sent and sizes', () => {
    const t = normalizeTest({ ok: true, camera_list: [{ id: 'a', name: 'Creek' }, { id: 'b' }], cut: true, change: { processed: 9, missing: 2, remap: { photos: 7 } } });
    expect(lookedLine(t)).toBe('2 cameras found: Creek, b, and more.');
    expect([t.canKeep, t.missing]).toEqual([7, 2]);
    expect(normalizeTest({ ok: true, change: { remap: { photos: 7, clash: 1 } } }).canKeep).toBe(0);
    expect([specFor('local', '', '/srv/photos'), specFor('local', 'a/b', '/srv/photos'), specFor('nas', 'cams')]).toEqual(['local:/srv/photos', 'local:/srv/photos/a/b', 'rclone:nas:cams']);
    expect([gb(32e9), gb(1.5e9), gb(2e6), gb(0)]).toEqual(['32 GB', '1.5 GB', '2 MB', '1 MB']);
    expect(normalizeKeeping({ sftp: { port: 99999 } }).sftp.port).toBe(0);
  });
  test('folders: only changed rows are sent; a new camera goes by name, an unknown camera id is left out', () => {
    const o = normalizeFolders(FOLDERS);
    const [a, b] = o.storages[0].folders;
    expect([firstCamera(a), firstCamera(b)]).toEqual(['cam-a', NEW_CAMERA]);
    const same = { '1|creek': { read: true, camera: 'cam-a' }, '1|new stand': { read: false, camera: NEW_CAMERA } };
    expect(folderPicks(o, same)).toEqual([]);
    expect(folderPicks(o, { ...same, '1|new stand': { read: true, camera: NEW_CAMERA } })).toEqual([{ storage: 1, folder: 'new stand', read: true, new_name: 'New stand' }]);
    expect(folderPicks(o, { ...same, '1|creek': { read: true, camera: 'gone' } })).toEqual([{ storage: 1, folder: 'creek', read: true }]);
    expect(folderPicks(o, { junk: { read: true, camera: 'x' } })).toEqual([]);
  });
  test('the Photos section opens the new screen and every call is a listed route', () => {
    expect(SERVER_SECTIONS.find((s) => s.id === 'photos')?.to).toBe('/settings/photos');
    expect(PHOTO_ROUTES.length).toBeGreaterThan(20);
    expect(new Set(PHOTO_ROUTES).size).toBe(PHOTO_ROUTES.length);
  });
});

describe('Photos settings', () => {
  const page = async () => {
    const w = mount(PhotoSettingsPage);
    await flushPromises();
    return w;
  };
  test('lists the places, connections, the inbox and why SD cards are off; no secret is on the page', async () => {
    const w = await page();
    expect(w.get('[data-test="storage-1"]').text()).toContain('1,200 photos');
    expect(w.get('[data-test="storage-2"]').text()).toContain('Not read now');
    expect(w.find('[data-test="remote-nas"]').exists()).toBe(false); // in use: its actions are on its storage's row
    expect(w.get('[data-test="keep-room"]').text()).toContain('32 GB');
    expect(w.text()).toContain('2222');
    expect(w.get('[data-test="sd-off"]').text()).toContain('needs the full install');
    expect(w.get('[data-test="sftp-pw"]').text()).toContain('None');
    expect(w.find('[data-test="sftp-newpw"]').exists()).toBe(false);
  });
  test('photos on an SFTP server: the row says which server, Change and the folder are right there, and uploads are said to go there', async () => {
    const sftp = { id: 1, kind: 'sftp', short: 'SFTP', name: 'SFTP (secure file transfer)', where: 'On your server (SFTP)', detail: 'camera@192.0.2.5:22 · folder cams', default: true, enabled: true, state: 'ok', photos: 19025, writable: true, spec: 'rclone:nas:cams' };
    answer = (c) => (c.path === '/sources' ? { body: { ...SOURCES, storages: [sftp] } } : undefined);
    const w = await page();
    const row = w.get('[data-test="storage-1"]').text();
    expect(row).toContain('camera@192.0.2.5:22 · folder cams');
    expect(row).toContain('19,025 photos');
    expect(row).not.toContain('SFTP: (');
    // the only storage: open without a tap
    await w.get('[data-test="storage-acts-1"] [data-test="remote-change"]').trigger('click');
    expect(nav.push).toHaveBeenLastCalledWith('/settings/photos/add?change=nas');
    await w.get('[data-test="storage-acts-1"] [data-test="remote-folder"]').trigger('click');
    expect(nav.push).toHaveBeenLastCalledWith('/settings/photos/add?connection=nas');
    expect(w.get('[data-test="keep-where"]').text()).toContain('go to your default storage (SFTP), not to this disk');
    // everything about storage is on this one screen
    for (const t of ['Where your photos are', 'Add photos', 'Upload photos', 'SFTP inbox', 'SD card import', 'Copying now', 'This server’s disk']) expect(w.text()).toContain(t);
  });
  test('a connection in use that no longer works can still be removed, after asking; a working one can’t', async () => {
    const st = { id: 1, kind: 'gone', short: 'Dropbox', name: 'Dropbox', where: 'On Dropbox', default: true, enabled: true, state: 'paused', photos: 9, spec: 'rclone:nas:' };
    const remote = { name: 'nas', label: 'Dropbox', edit: null, connected: true, current: true };
    answer = (c) => (c.path === '/sources' ? { body: { ...SOURCES, storages: [st], remotes: [remote] } } : undefined);
    expect((await page()).find('[data-test="remote-remove"]').exists()).toBe(false);
    answer = (c) => (c.path === '/sources' ? { body: { ...SOURCES, storages: [st], remotes: [{ ...remote, problem: 'No longer supported.' }] } } : undefined);
    const w = await page();
    await w.get('[data-test="remote-remove"]').trigger('click');
    expect(of('DELETE', '/sources/remotes/nas')).toHaveLength(0);
    await w.get('[data-test="remote-remove-yes"]').trigger('click');
    await flushPromises();
    expect(of('DELETE', '/sources/remotes/nas')).toHaveLength(1);
  });
  test('photos can’t be saved on a storage that is only read: said, with the way out', async () => {
    answer = (c) => (c.path === '/sources' ? { body: { ...SOURCES, storages: [{ ...SOURCES.storages[0], writable: false }] } } : undefined);
    expect((await page()).get('[data-test="keep-where"]').text()).toContain('can only read your default storage');
  });
  test('a problem with the inbox is said by the inbox, not in an open storage row', async () => {
    answer = (c) => (c.path === '/sftp/password' ? { status: 500, body: { detail: 'no room left' } } : undefined);
    const w = await page();
    await w.get('[data-test="storage-1"]').trigger('click');
    await w.get('[data-test="sftp-newpw-go"]').trigger('click');
    await flushPromises();
    expect(w.get('[data-test="photos-problem-line"]').text()).toContain('No room left');
    expect(w.find('[data-test="photos-row-problem"]').exists()).toBe(false);
  });
  test('the server is down: says so, no rows, no crash', async () => {
    answer = () => ({ status: 500, body: { detail: 'boom' } });
    const w = await page();
    expect(w.get('[data-test="photos-error"]').text()).not.toBe('');
    expect(w.find('[data-test="storage-1"]').exists()).toBe(false);
  });
  test('photos from a public share link: always says who can see them', async () => {
    expect((await page()).find('[data-test="link-reminder"]').exists()).toBe(false);
    answer = (c) => (c.path === '/sources' ? { body: { ...SOURCES, share_link: { reminder: 'Anyone who has the link can see them.' } } } : undefined);
    expect((await page()).get('[data-test="link-reminder"]').text()).toContain('Anyone who has the link');
  });
  test('Remove asks first and sends the choice; a refusal is shown in the server’s words', async () => {
    const w = await page();
    await w.get('[data-test="storage-2"]').trigger('click');
    expect(w.find('[data-test="storage-acts-1"]').exists()).toBe(false);
    await w.get('[data-test="storage-acts-2"] [data-test="storage-remove"]').trigger('click');
    expect(of('POST', '/storages/2/remove')).toHaveLength(0);
    await w.get('[data-test="storage-remove-keep"]').trigger('click');
    await flushPromises();
    expect(of('POST', '/storages/2/remove')[0].body).toEqual({ photos: 'keep' });
    answer = (c) => (c.path === '/storages/2/start' ? { status: 409, body: { detail: 'that drive is unplugged' } } : undefined);
    await w.get('[data-test="storage-acts-2"] [data-test="storage-start"]').trigger('click');
    await flushPromises();
    expect(w.text()).toContain('That drive is unplugged');
  });
  test('the inbox turned on for the first time shows the password the server made with it', async () => {
    answer = (c) => (c.method === 'PUT' && c.path === '/sftp' ? { body: { enabled: true, password: 'made-up-first-pass' } } : c.path === '/storage' ? { body: { sftp: { enabled: on } } } : undefined);
    let on = false;
    const w = await page();
    on = true;
    await w.get('[data-test="sftp-on"]').trigger('click');
    await flushPromises();
    expect(w.get('[data-test="sftp-newpw"]').text()).toContain('made-up-first-pass');
  });
  test('a new inbox password is shown once and is gone after a reload of the screen', async () => {
    answer = (c) => (c.path === '/sftp/password' ? { body: { password: 'made-up-inbox-pass' } } : undefined);
    const w = await page();
    await w.get('[data-test="sftp-newpw-go"]').trigger('click');
    await flushPromises();
    expect(w.get('[data-test="sftp-newpw"]').text()).toContain('made-up-inbox-pass');
    expect(JSON.stringify([localStorage, sessionStorage])).not.toContain('made-up-inbox-pass');
    w.unmount();
    answer = () => undefined;
    expect((await page()).text()).not.toContain('made-up-inbox-pass');
  });
  test('adding a key: an empty box is refused here, the server’s refusal keeps the text, a good key clears the box', async () => {
    answer = (c) => (c.path === '/sftp/keys' && c.body.key === 'not a key' ? { status: 400, body: { detail: 'that is not a public key' } } : undefined);
    const w = await page();
    await w.get('[data-test="sftp-key-open"]').trigger('click');
    await w.get('[data-test="sftp-key-add"]').trigger('click');
    expect(of('POST', '/sftp/keys')).toHaveLength(0);
    await w.get('[data-test="sftp-key-text"]').setValue('not a key');
    await w.get('[data-test="sftp-key-add"]').trigger('click');
    await flushPromises();
    expect(w.text()).toContain('That is not a public key.');
    expect((w.get('[data-test="sftp-key-text"]').element as HTMLTextAreaElement).value).toBe('not a key');
    await w.get('[data-test="sftp-key-text"]').setValue('ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMadeUpKeyMadeUpKeyMadeUpKeyMadeUpKeyMadeUpKe cam');
    await w.get('[data-test="sftp-key-add"]').trigger('click');
    await flushPromises();
    expect(of('POST', '/sftp/keys').at(-1)!.body.key).toMatch(/^ssh-ed25519 /);
    expect(w.find('[data-test="sftp-key-text"]').exists()).toBe(false);
  });
});

describe('Add a place for photos', () => {
  const page = async () => {
    const w = mount(PhotoAddPage);
    await flushPromises();
    return w;
  };
  test('the first screen asks one thing: what kind of place, from the server’s list', async () => {
    const w = await page();
    for (const t of ['add-local', 'add-link', 'add-form-sftp', 'add-form-webdav', 'add-oauth-drive']) expect(w.find(`[data-test="${t}"]`).exists()).toBe(true);
    expect(w.find('[data-test="add-form"]').exists()).toBe(false);
  });
  test('SFTP: a missing address is named; the key is shown and must be confirmed before anything is saved', async () => {
    answer = (c) => (c.path === '/sources/sftp/hostkey' ? { body: { host: 'nas.example', port: 22, fingerprint: 'SHA256:madeuphostkey', key_type: 'ssh-ed25519' } } : c.path === '/sources/remotes' ? { body: { name: 'nas2', start: 'cams' } } : c.path === '/sources/browse' ? { body: { path: 'cams', dirs: ['creek'], jpgs: 0 } } : undefined);
    const w = await page();
    await w.get('[data-test="add-form-sftp"]').trigger('click');
    await w.get('[data-test="add-form"]').trigger('submit');
    expect(w.get('[data-test="add-problem"]').text()).toBe('Fill in “Address”.');
    await w.get('[data-test="field-host"]').setValue('nas.example');
    await w.get('[data-test="field-pass"]').setValue('made-up-pass');
    await w.get('[data-test="add-form"]').trigger('submit');
    await flushPromises();
    expect(w.get('[data-test="add-hostkey"]').text()).toContain('SHA256:madeuphostkey');
    await w.get('[data-test="add-form"]').trigger('submit');
    await flushPromises();
    expect(of('POST', '/sources/remotes')).toHaveLength(0);
    await w.get('[data-test="add-trust"]').setValue(true);
    await w.get('[data-test="add-form"]').trigger('submit');
    await flushPromises();
    expect(of('POST', '/sources/remotes')[0].body).toEqual({ provider: 'sftp', fields: { host: 'nas.example', port: '22', pass: 'made-up-pass', host_key_fingerprint: 'SHA256:madeuphostkey' } });
    expect(w.find('[data-test="folder-creek"]').exists()).toBe(true);
    expect(w.html()).not.toContain('made-up-pass');
  });
  test('an http address: the server’s warning is shown and nothing is sent until it is accepted', async () => {
    answer = (c) => (c.path === '/sources/plain-warning' ? { body: { warning: 'nas.example is not encrypted.' } } : c.path === '/sources/remotes' ? { status: 400, body: { detail: 'could not reach it' } } : undefined);
    const w = await page();
    await w.get('[data-test="add-form-webdav"]').trigger('click');
    await w.get('[data-test="field-url"]').setValue('http://nas.example/dav');
    await w.get('[data-test="add-form"]').trigger('submit');
    await flushPromises();
    expect(w.get('[data-test="add-plain"]').text()).toContain('nas.example is not encrypted.');
    expect(of('POST', '/sources/remotes')).toHaveLength(0);
    await w.get('[data-test="add-plain-ok"]').setValue(true);
    await w.get('[data-test="add-form"]').trigger('submit');
    await flushPromises();
    expect(of('POST', '/sources/remotes')[0].body.fields.plain_ok).toBe(true);
    expect(w.get('[data-test="add-problem"]').text()).toBe('Couldn’t connect. Could not reach it.');
  });
  test('cloud sign-in: the page shows a link and never opens it; the pasted address finishes it', async () => {
    answer = (c) => (c.path === '/sources/oauth/start' ? { body: { auth_url: 'https://accounts.example.com/auth?made=up' } } : c.path === '/sources/oauth/finish' ? { body: { name: 'drive' } } : c.path === '/sources/browse' ? { body: { path: '', dirs: [], jpgs: 3 } } : undefined);
    const w = await page();
    await w.get('[data-test="add-oauth-drive"]').trigger('click');
    expect(w.get('[data-test="add-signin"]').text()).toContain('security settings');
    await w.get('[data-test="signin-start"]').trigger('click');
    await flushPromises();
    const a = w.get('[data-test="signin-link"]');
    expect([a.attributes('href'), a.attributes('target'), a.attributes('rel')]).toEqual(['https://accounts.example.com/auth?made=up', '_blank', 'noopener noreferrer']);
    expect(opened).not.toHaveBeenCalled();
    await w.get('[data-test="signin-finish"]').trigger('click');
    expect(w.get('[data-test="add-problem"]').text()).toContain('Paste the address');
    await w.get('[data-test="signin-pasted"]').setValue('http://localhost:53682/?state=made&code=up');
    await w.get('[data-test="signin-finish"]').trigger('click');
    await flushPromises();
    expect(of('POST', '/sources/oauth/finish')[0].body).toEqual({ url: 'http://localhost:53682/?state=made&code=up' });
    expect(w.text()).toContain('3 photos right in this folder');
  });
  test.each(['javascript:alert(1)', 'http://accounts.example.com/auth', '', 7])('a sign-in address that is not https (%j) is never made a link', async (auth_url) => {
    answer = (c) => (c.path === '/sources/oauth/start' ? { body: { auth_url } } : undefined);
    const w = await page();
    await w.get('[data-test="add-oauth-drive"]').trigger('click');
    await w.get('[data-test="signin-start"]').trigger('click');
    await flushPromises();
    expect(w.find('[data-test="signin-link"]').exists()).toBe(false);
    expect(w.get('[data-test="add-problem"]').text()).not.toBe('');
  });
  test('share link: a refused link says why; a good one needs the warning accepted and sends its version', async () => {
    let ok = false;
    answer = (c) => (c.path === '/sources/sharelink/check' ? { body: ok ? { ok: true, label: 'Nextcloud share', host: 'cloud.example.com', password: true } : { ok: false, message: 'This service needs a sign-in.', service: 'Example Photos' } } : c.path === '/sources/sharelink' ? { body: { name: 'share1', start: '' } } : c.path === '/sources/browse' ? { body: { dirs: ['creek'] } } : undefined);
    const w = await page();
    await w.get('[data-test="add-link"]').trigger('click');
    await w.get('[data-test="link-check"]').trigger('click');
    expect(w.get('[data-test="add-problem"]').text()).toBe('Paste the link first.');
    await w.get('[data-test="link-url"]').setValue('https://cloud.example.com/s/madeup');
    await w.get('[data-test="link-check"]').trigger('click');
    await flushPromises();
    expect(w.get('[data-test="link-no"]').text()).toContain('This service needs a sign-in.');
    ok = true;
    await w.get('[data-test="link-check"]').trigger('click');
    await flushPromises();
    expect(w.get('[data-test="link-warning"]').text()).toContain('Check your state’s rules.');
    expect(w.get('[data-test="link-connect"]').attributes('disabled')).toBeDefined();
    await w.get('[data-test="link-password"]').setValue('made-up-link-pass');
    await w.get('[data-test="link-accept"]').setValue(true);
    await w.get('[data-test="link-connect"]').trigger('click');
    await flushPromises();
    expect(of('POST', '/sources/sharelink')[0].body).toEqual({ url: 'https://cloud.example.com/s/madeup', password: 'made-up-link-pass', accept: true, disclaimer_version: 3, plain_ok: false });
    expect(w.html()).not.toContain('made-up-link-pass');
  });
  test('a folder on this server: open, look, then “read it too” adds it and goes to the folders', async () => {
    answer = (c) => (c.path === '/sources/browse' ? { body: c.query.includes('path=cams') ? { path: 'cams', dirs: [], jpgs: 0 } : { path: '', dirs: ['cams'], jpgs: 0 } } : c.path === '/sources/test' ? { body: { ok: true, camera_list: [{ id: 'a', name: 'Creek' }], change: {} } } : undefined);
    const w = await page();
    await w.get('[data-test="add-local"]').trigger('click');
    await flushPromises();
    expect(of('GET', '/sources/browse')[0].query).toBe('?remote=local&path=');
    await w.get('[data-test="folder-cams"]').trigger('click');
    await flushPromises();
    expect(w.find('[data-test="folder-up"]').exists()).toBe(true);
    await w.get('[data-test="folder-use"]').trigger('click');
    await flushPromises();
    expect(of('POST', '/sources/test')[0].body).toEqual({ source: 'local:/srv/photos/cams' });
    expect(w.get('[data-test="looked-line"]').text()).toBe('Camera found: Creek.');
    await w.get('[data-test="looked-add"]').trigger('click');
    await flushPromises();
    expect(of('POST', '/storages')[0].body.source).toBe('local:/srv/photos/cams');
    expect(nav.navigate).toHaveBeenCalledWith('/settings/photos/folders', 'back', 'replace');
  });
  test('a folder the server reads already can’t be added twice; a folder that can’t be read says why', async () => {
    let fail = true;
    answer = (c) => (c.path === '/sources/browse' ? { body: { path: '', dirs: [], jpgs: 0 } } : c.path === '/sources/test' ? { body: fail ? { ok: false, error: 'No photos there.' } : { ok: true, camera_list: [{ id: 'a' }] } } : undefined);
    const w = await page();
    await w.get('[data-test="add-local"]').trigger('click');
    await flushPromises();
    await w.get('[data-test="folder-use"]').trigger('click');
    await flushPromises();
    expect(w.get('[data-test="add-problem"]').text()).toBe('No photos there.');
    fail = false;
    await w.get('[data-test="folder-use"]').trigger('click');
    await flushPromises();
    expect(w.find('[data-test="looked-already"]').exists()).toBe(true);
    expect(w.find('[data-test="looked-add"]').exists()).toBe(false);
  });
  test('opened for a saved connection it goes straight to its folders; an unknown name does not', async () => {
    nav.query = { connection: 'nas' };
    answer = (c) => (c.path === '/sources/browse' ? { body: { dirs: ['cams'] } } : undefined);
    expect((await page()).find('[data-test="folder-cams"]').exists()).toBe(true);
    expect(of('GET', '/sources/browse')[0].query).toBe('?remote=nas&path=');
    nav.query = { connection: ['x'] };
    expect((await page()).find('[data-test="add-local"]').exists()).toBe(true);
  });
});

describe('Folders and cameras', () => {
  const page = async () => {
    const w = mount(FoldersPage);
    await flushPromises();
    return w;
  };
  test('one Save: off until something changes, sends only the changed row', async () => {
    const w = await page();
    expect(w.get('[data-test="folders-save"]').attributes('disabled')).toBeDefined();
    const row = w.get('[data-test="folder-row-creek"]');
    expect((row.get('select').element as HTMLSelectElement).value).toBe('cam-a');
    await row.get('select').setValue('cam-b');
    await w.get('[data-test="folders-save"]').trigger('click');
    await flushPromises();
    expect(of('POST', '/folders')[0].body).toEqual({ folders: [{ storage: 1, folder: 'creek', read: true, camera: 'cam-b' }] });
    expect(w.get('[data-test="folders-note"]').text()).toContain('Saved 1 folder.');
  });
  test('a folder that is not read has no camera pick; a refusal keeps the choice and says why', async () => {
    answer = (c) => (c.method === 'POST' ? { status: 400, body: { detail: 'Not saved: two folders can’t be one camera' } } : undefined);
    const w = await page();
    expect(w.get('[data-test="folder-row-new stand"]').find('select').exists()).toBe(false);
    await w.get('[data-test="folder-row-creek"] select').setValue('cam-b');
    await w.get('[data-test="folders-save"]').trigger('click');
    await flushPromises();
    expect(w.get('[data-test="folders-problem"]').text()).toBe('Not saved. two folders can’t be one camera');
    expect((w.get('[data-test="folder-row-creek"] select').element as HTMLSelectElement).value).toBe('cam-b');
  });
  test.each(JUNK)('junk folders %j: an empty screen that says what to do', async (raw) => {
    answer = () => ({ body: raw });
    const w = await page();
    expect(w.text()).toContain('No photo storage yet');
  });
});

describe('place names', () => {
  test('a whole path is never shown: the kind and the end of it', async () => {
    const { placeName } = await import('../../src/server/photos');
    expect(placeName({ short: 'Folder', name: 'Folder /srv/data/trail/photos' })).toBe('Folder: …/trail/photos');
    expect(placeName({ short: 'Folder', name: 'Folder /photos' })).toBe('Folder: photos');
    expect(placeName({ short: 'Example Drive', name: 'Example Drive' })).toBe('Example Drive');
    expect(placeName({ name: 'x'.repeat(300) }).length).toBeLessThan(61);
    expect([placeName(null), placeName(7), placeName({ short: 4, name: [] })]).toEqual(['', '', '']);
  });
});

describe('Change a saved connection', () => {
  const REMOTES = [
    { name: 'nas', label: 'Home NAS', edit: 'form', connected: true },
    { name: 'drive', label: 'Example Drive', edit: 'oauth', provider: 'drive', connected: true, client_id: '' },
    { name: 'link1', label: 'Shared folder', edit: 'link', share_link: true, has_password: true, connected: true },
    { name: 'odd', label: 'Old kind', edit: null, connected: true },
  ];
  const sources = (c: Call) => (c.path === '/sources' && c.method === 'GET' ? { body: { ...SOURCES, remotes: REMOTES } } : undefined);
  const EDIT = { name: 'nas', provider: 'sftp', values: { host: 'nas.example.com', port: 22, pass: 'never-sent' }, saved: ['pass'] };
  const page = async (change: unknown, more: (c: Call) => { status?: number; body?: unknown } | undefined = () => undefined) => {
    nav.query = { change };
    answer = (c) => more(c) ?? sources(c) ?? (c.path === '/sources/remotes/nas' && c.method === 'GET' ? { body: EDIT } : undefined);
    const w = mount(PhotoAddPage);
    await flushPromises();
    return w;
  };
  test('what the server sends for the form is cleaned: no junk, never a secret it didn’t mark', () => {
    for (const j of JUNK) expect(normalizeEdit(j)).toBeNull();
    expect(normalizeEdit({ provider: 'NOT OK' })).toBeNull();
    expect(normalizeEdit({ provider: 'sftp', values: { host: 'h', port: 22, ok: true, 'bad key': 'x', odd: { a: 1 } }, saved: ['pass', 5, 'bad key'] })).toEqual({ provider: 'sftp', values: { host: 'h', port: '22', ok: 'true', odd: '' }, saved: ['pass'] });
    const p = normalizeSources({ providers: { x: { fields: [{ name: 'pass', label: 'Password', kind: 'password', required: true }] } } }).providers.x;
    expect(formValues(p, {})).toEqual({ problem: 'Fill in “Password”.' });
    expect(formValues(p, {}, ['pass'])).toEqual({ fields: { pass: '' } });
  });
  test('the Photos screen offers Change on a connection, by its kind', async () => {
    answer = sources;
    nav.query = {};
    const w = mount(PhotoSettingsPage);
    await flushPromises();
    await w.get('[data-test="remote-drive"]').trigger('click');
    expect(w.get('[data-test="remote-change"]').text()).toBe('Sign in again');
    expect(w.get('[data-test="remote-app"]').text()).toBe('Signed in with the standard sign-in app.');
    await w.get('[data-test="remote-change"]').trigger('click');
    expect(nav.push).toHaveBeenCalledWith('/settings/photos/add?change=drive');
    await w.get('[data-test="remote-odd"]').trigger('click');
    expect(w.find('[data-test="remote-change"]').exists()).toBe(false);
  });
  test('a form connection: saved values are filled in, a saved password is kept when left empty, the same server isn’t asked for its key again', async () => {
    const w = await page('nas');
    expect(w.get('[data-test="change-note"]').text()).toContain('if the test fails, the saved settings stay');
    expect((w.get('[data-test="field-host"]').element as HTMLInputElement).value).toBe('nas.example.com');
    const pass = w.get('[data-test="field-pass"]').element as HTMLInputElement;
    expect([pass.value, pass.placeholder]).toEqual(['', 'Saved: leave empty to keep it']);
    await w.get('[data-test="add-form"]').trigger('submit');
    await flushPromises();
    expect(of('POST', '/sources/sftp/hostkey')).toHaveLength(0);
    expect(of('PUT', '/sources/remotes/nas')[0].body).toEqual({ provider: 'sftp', fields: { host: 'nas.example.com', port: '22', pass: '' }, clear: [] });
    expect(of('POST', '/sources/remotes')).toHaveLength(0);
    expect(nav.navigate).toHaveBeenCalledWith('/settings/photos', 'back', 'replace');
  });
  test('another address is another server: its key is shown and trusted first; “Remove the saved password” is sent', async () => {
    const w = await page('nas', (c) => (c.path === '/sources/sftp/hostkey' ? { body: { host: 'other.example.com', port: 22, fingerprint: 'SHA256:madeup', key_type: 'ed25519' } } : undefined));
    await w.get('[data-test="field-host"]').setValue('other.example.com');
    await w.get('[data-test="clear-pass"]').setValue(true);
    await w.get('[data-test="add-form"]').trigger('submit');
    await flushPromises();
    expect(w.get('[data-test="add-hostkey"]').text()).toContain('SHA256:madeup');
    expect(of('PUT', '/sources/remotes/nas')).toHaveLength(0);
    await w.get('[data-test="add-trust"]').setValue(true);
    await w.get('[data-test="add-form"]').trigger('submit');
    await flushPromises();
    expect(of('PUT', '/sources/remotes/nas')[0].body).toEqual({ provider: 'sftp', fields: { host: 'other.example.com', port: '22', pass: '', host_key_fingerprint: 'SHA256:madeup' }, clear: ['pass'] });
  });
  test('a failed test keeps the saved settings and clears what was typed as a password', async () => {
    const w = await page('nas', (c) => (c.method === 'PUT' ? { status: 400, body: { detail: 'the password was refused' } } : undefined));
    await w.get('[data-test="field-pass"]').setValue('typed-secret');
    await w.get('[data-test="add-form"]').trigger('submit');
    await flushPromises();
    expect(w.get('[data-test="add-problem"]').text()).toBe('Not changed: the saved settings are kept. The password was refused.');
    expect((w.get('[data-test="field-pass"]').element as HTMLInputElement).value).toBe('');
    expect(nav.navigate).not.toHaveBeenCalled();
  });
  test.each(['gone', 'odd', ['nas'], 7, '../x'])('a connection that can’t be changed (%j) says so or shows the first screen, and sends nothing', async (change) => {
    const w = await page(change);
    expect(w.find('[data-test="add-form"]').exists()).toBe(false);
    expect(calls.filter((c) => c.method !== 'GET')).toHaveLength(0);
  });
  test('a form the server no longer knows says so', async () => {
    const w = await page('nas', (c) => (c.path === '/sources/remotes/nas' ? { body: { provider: 'gopher', values: {} } } : undefined));
    expect(w.get('[data-test="add-error"]').text()).toContain('can’t be changed here');
    expect(w.find('[data-test="add-form"]').exists()).toBe(false);
  });
  test('a cloud connection signs in again under its own name; your own app’s ID is under Advanced', async () => {
    const w = await page('drive', (c) => (c.path === '/sources/oauth/start' ? { body: { auth_url: 'https://accounts.example.com/auth?made=up' } } : c.path === '/sources/oauth/finish' ? { body: { name: 'drive', changed: true } } : undefined));
    expect(w.get('[data-test="add-signin"]').text()).toContain('Sign in again: Example Drive');
    expect(w.find('[data-test="signin-client-id"]').exists()).toBe(false);
    await w.get('[data-test="signin-advanced"]').trigger('click');
    expect(w.get('[data-test="signin-drive-note"]').text()).toContain('retired during 2026');
    await w.get('[data-test="signin-client-secret"]').setValue('made-up-secret');
    await w.get('[data-test="signin-start"]').trigger('click');
    await flushPromises();
    expect(w.get('[data-test="add-problem"]').text()).toBe('Type your app’s client ID too, or clear the secret.');
    expect(of('POST', '/sources/oauth/start')).toHaveLength(0);
    await w.get('[data-test="signin-client-id"]').setValue(' made-up-id.apps.example.com ');
    await w.get('[data-test="signin-start"]').trigger('click');
    await flushPromises();
    expect(of('POST', '/sources/oauth/start')[0].body).toEqual({ provider: 'drive', client_id: 'made-up-id.apps.example.com', client_secret: 'made-up-secret', replace: 'drive' });
    expect(opened).not.toHaveBeenCalled();
    await w.get('[data-test="signin-pasted"]').setValue('http://localhost:53682/?state=made&code=up');
    await w.get('[data-test="signin-finish"]').trigger('click');
    await flushPromises();
    expect(of('GET', '/sources/browse')).toHaveLength(0);
    expect(nav.navigate).toHaveBeenCalledWith('/settings/photos', 'back', 'replace');
  });
  test('a new sign-in without Advanced sends no app of its own', async () => {
    nav.query = {};
    answer = (c) => (c.path === '/sources/oauth/start' ? { body: { auth_url: 'https://accounts.example.com/auth' } } : undefined);
    const w = mount(PhotoAddPage);
    await flushPromises();
    await w.get('[data-test="add-oauth-drive"]').trigger('click');
    await w.get('[data-test="signin-start"]').trigger('click');
    await flushPromises();
    expect(of('POST', '/sources/oauth/start')[0].body).toEqual({ provider: 'drive', client_id: '', client_secret: '', replace: '' });
  });
  test('a share link: only a password needs no warning; a new link needs it accepted, then its folder is chosen', async () => {
    const w = await page('link1', (c) => (c.path === '/sources/sharelink/change' ? { body: c.body.url ? { name: 'link1', changed: true, link_changed: true, start: '' } : { name: 'link1', changed: true } } : c.path === '/sources/browse' ? { body: { path: '', dirs: [], jpgs: 2 } } : undefined));
    expect(w.get('[data-test="add-relink"]').text()).toContain('one is saved: leave empty to keep it');
    await w.get('[data-test="add-relink"]').trigger('submit');
    expect(w.get('[data-test="add-problem"]').text()).toBe('Paste a new link or type its password first.');
    expect(w.find('[data-test="link-warning"]').exists()).toBe(false);
    await w.get('[data-test="relink-password"]').setValue('made-up');
    await w.get('[data-test="add-relink"]').trigger('submit');
    await flushPromises();
    expect(of('POST', '/sources/sharelink/change')[0].body).toEqual({ name: 'link1', url: '', password: 'made-up', accept: false, disclaimer_version: 3, plain_ok: false });
    expect(nav.navigate).toHaveBeenCalledWith('/settings/photos', 'back', 'replace');

    await w.get('[data-test="relink-url"]').setValue('http://cloud.example.com/s/madeup');
    expect(w.get('[data-test="relink-save"]').attributes('disabled')).toBeDefined();
    await w.get('[data-test="link-accept"]').setValue(true);
    await w.get('[data-test="add-relink"]').trigger('submit');
    expect(w.get('[data-test="add-problem"]').text()).toContain('Send it unencrypted');
    await w.get('[data-test="relink-plain"]').setValue(true);
    await w.get('[data-test="add-relink"]').trigger('submit');
    await flushPromises();
    expect(of('POST', '/sources/sharelink/change')[1].body).toEqual({ name: 'link1', url: 'http://cloud.example.com/s/madeup', password: '', accept: true, disclaimer_version: 3, plain_ok: true });
    expect(of('GET', '/sources/browse')[0].query).toBe('?remote=link1&path=');
    expect(w.text()).toContain('2 photos right in this folder');
  });
  test('a refused link keeps the saved one and says why', async () => {
    const w = await page('link1', (c) => (c.path === '/sources/sharelink/change' ? { status: 400, body: { detail: 'that link has no shared folder' } } : undefined));
    await w.get('[data-test="relink-password"]').setValue('made-up');
    await w.get('[data-test="add-relink"]').trigger('submit');
    await flushPromises();
    expect(w.get('[data-test="add-problem"]').text()).toBe('Not changed: the saved link is kept. That link has no shared folder.');
    expect((w.get('[data-test="relink-password"]').element as HTMLInputElement).value).toBe('');
  });
});

describe('The drive photos are kept on', () => {
  const keeping = (drive: unknown, hardware: unknown = {}) => (c: Call) => (c.path === '/storage' ? { body: { ...KEEPING, drive, hardware } } : undefined);
  const page = async () => {
    const w = mount(PhotoSettingsPage);
    await flushPromises();
    return w;
  };
  test('junk says nothing wrong and never crashes', () => {
    for (const j of JUNK) expect(normalizeKeeping(j).drive).toEqual({ present: false, label: '', fs: '', free: 0, total: 0, low: false, ownLow: false, keepNote: '', keepRisk: false, keepHowto: '', model: '', pi: false });
    expect(normalizeKeeping({ drive: { present: 'yes', free_bytes: -5, total_bytes: 'big', keeping_howto: '../../x' }, hardware: 'pi' }).drive).toMatchObject({ present: false, free: 0, total: 0, keepHowto: '' });
    expect(driveLines('ext4')).toEqual(['DRIVE=photo-drive', 'DRIVE_FS=ext4', 'DRIVE_OPTIONS=noatime']);
    expect(driveLines('$(rm -rf)')).toEqual(['DRIVE=photo-drive', 'DRIVE_FS=exfat']);
  });
  test('an external drive: its name, room of its size, and a warning when it is almost full', async () => {
    answer = keeping({ present: true, label: 'CHFPHOTOS', fs: 'exfat', free_bytes: 2e9, total_bytes: 64e9, low_space: true, health: 'ok', health_text: 'Healthy', uses_library: true });
    const w = await page();
    expect(w.get('[data-test="drive-row"]').text()).toContain('CHFPHOTOS');
    expect(w.get('[data-test="keep-room"]').text()).toContain('2.0 GB of 64 GB');
    expect(w.get('[data-test="drive-low"]').text()).toContain('almost full');
    expect(w.find('[data-test="drive-steps-open"]').exists()).toBe(false);
  });
  test('no drive: the steps to add one open in place, with the lines for the format picked; a Pi is told it’s best', async () => {
    answer = keeping({ present: false, where_free_bytes: 5e9, where_low_space: true, uses_library: true, keeping_text: 'Photos are kept inside the container: an update would lose them.', keeping_howto: 'keep-your-photos' }, { model: 'Raspberry Pi 5', is_pi: true });
    const w = await page();
    expect(w.get('[data-test="keep-room"]').text()).toContain('Raspberry Pi 5');
    expect(w.get('[data-test="drive-low"]').text()).toContain('Space is low');
    expect(w.find('[data-test="drive-steps"]').exists()).toBe(false);
    expect(w.get('[data-test="drive-steps-open"]').text()).toContain('Raspberry Pi');
    await w.get('[data-test="drive-steps-open"]').trigger('click');
    expect(w.get('[data-test="drive-env"]').text()).toBe('DRIVE=photo-drive\nDRIVE_FS=exfat');
    await w.get('[data-test="drive-fs"]').setValue('ext4');
    expect(w.get('[data-test="drive-env"]').text()).toBe('DRIVE=photo-drive\nDRIVE_FS=ext4\nDRIVE_OPTIONS=noatime');
    expect(w.get('[data-test="drive-keep"]').text()).toContain('an update would lose them');
    await w.get('[data-test="drive-keep-howto"]').trigger('click');
    expect(nav.push).toHaveBeenCalledWith('/howto/keep-your-photos');
    expect(calls.filter((c) => c.method !== 'GET')).toHaveLength(0);
  });
});

describe('The notes', () => {
  test('a paused share link is read, accepted with its version and read again; a connection’s problem is said in words', async () => {
    const remotes = [{ name: 'link1', label: 'Shared folder', edit: 'link', share_link: true, accepted_ok: false, connected: true, problem: { message: 'This link is paused.' } }];
    answer = (c) => (c.path === '/sources' ? { body: { ...SOURCES, remotes } } : undefined);
    expect(normalizeSources({ remotes }).remotes[0]).toMatchObject({ needsAccept: true, problem: 'This link is paused.' });
    expect(normalizeSources({ remotes: [{ name: 'a', share_link: true }, { name: 'b', accepted_ok: false }] }).remotes.map((r) => r.needsAccept)).toEqual([false, false]);
    const w = mount(PhotoSettingsPage);
    await flushPromises();
    expect(w.get('[data-test="remote-link1"]').text()).toContain('This link is paused.');
    await w.get('[data-test="remote-link1"]').trigger('click');
    expect(w.get('[data-test="remote-accept"]').text()).toContain('Only use a link to your own photos.');
    expect(w.get('[data-test="remote-accept-go"]').attributes('disabled')).toBeDefined();
    await w.get('[data-test="remote-accept-box"]').setValue(true);
    await w.get('[data-test="remote-accept-go"]').trigger('click');
    await flushPromises();
    expect(of('POST', '/sources/sharelink/accept')[0].body).toEqual({ name: 'link1', accept: true, disclaimer_version: 3 });
  });
  test('Folders: the note that uploads go somewhere else now (OK tells the server), photos waiting, and fingerprinting', async () => {
    const more = { default_note: { message: 'Uploads now go to Home NAS.' }, imports_waiting: { waiting: 3 }, fingerprints: { done: 40, total: 9000, finished: false } };
    answer = (c) => (c.path === '/folders' ? { body: { ...FOLDERS, ...more } } : undefined);
    const w = mount(FoldersPage);
    await flushPromises();
    expect(w.get('[data-test="folders-waiting"]').text()).toBe('3 imported photos wait on this server to be sent to your storage.');
    expect(w.get('[data-test="folders-fingerprints"]').text()).toContain('40 of 9,000');
    expect(w.get('[data-test="folders-default-note"]').text()).toContain('Uploads now go to Home NAS.');
    await w.get('[data-test="folders-default-ok"]').trigger('click');
    await flushPromises();
    expect(of('POST', '/storages/note/seen')).toHaveLength(1);
    expect(w.find('[data-test="folders-default-note"]').exists()).toBe(false);
    for (const junk of [{ default_note: 'x', imports_waiting: 7, fingerprints: 'x' }, { default_note: { message: 5 }, imports_waiting: { waiting: -2 }, fingerprints: { done: 5, total: 0 } }, { fingerprints: { done: 9, total: 4, finished: true } }])
      expect(normalizeFolders(junk)).toMatchObject({ note: '', waiting: '', fingerprints: null });
    expect(normalizeFolders({ imports_waiting: { problem: 'The storage is offline.' }, fingerprints: { done: 99, total: 4 } })).toMatchObject({ waiting: 'The storage is offline.', fingerprints: { done: 4, total: 4 } });
  });
});
