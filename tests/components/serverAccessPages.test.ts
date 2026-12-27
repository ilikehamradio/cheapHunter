// The server shell's Sharing & access and Backup & restore screens against a fake server (fetch faked; every key,
// address and password here is made up).
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

const push = vi.fn();
const back = vi.fn();
const where = vi.hoisted(() => ({ query: {} as Record<string, unknown> }));
vi.mock('vue-router', () => ({ useRoute: () => where }));
let leave: () => void = () => {};
vi.mock('@ionic/vue', () => ({ onIonViewWillEnter: (f: () => void) => onMounted(f), onIonViewDidLeave: (f: () => void) => (leave = f), useIonRouter: () => ({ push, back }) }));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));
vi.mock('../../src/lib/platform/share', () => ({ copyText: vi.fn(async () => {}) }));

import { copyText } from '../../src/lib/platform/share';
import { ACCESS_ROUTES, b64, backupName, checkAddress, fileProblem, reopen, serverBack, KEY_DEVICE, MAX_BACKUP_BYTES, normalizeAddress, normalizeKey, passwordProblem, restoreProblem } from '../../src/server/access';
import { SERVER_SECTIONS, sectionRoute } from '../../src/server/nav';
import BackupPage from '../../src/server/views/BackupPage.vue';
import SharingPage from '../../src/server/views/SharingPage.vue';

const KEY = 'made-up-admin-key-0123456789';
type Call = { method: string; path: string; headers: Record<string, string>; body: any };
let calls: Call[] = [];
let answer: (c: Call) => { status?: number; body?: unknown; raw?: BodyInit; headers?: Record<string, string> } | undefined;
let publicUrl = 'https://forecast.example.com';

beforeEach(() => {
  calls = [];
  publicUrl = 'https://forecast.example.com';
  answer = () => undefined;
  push.mockClear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const headers = Object.fromEntries(Object.entries((init.headers ?? {}) as Record<string, string>));
      let body: any = init.body;
      if (typeof body === 'string') body = JSON.parse(body);
      const c = { method: init.method ?? 'GET', path: new URL(url, 'http://shell.test').pathname, headers, body };
      calls.push(c);
      const a = answer(c);
      if (a?.raw !== undefined) return new Response(a.raw, { status: a.status ?? 200, headers: a.headers });
      let out: unknown = a?.body;
      if (!a) {
        if (c.path.endsWith('/admin/settings')) {
          if (c.method === 'PUT') publicUrl = c.body.public_url;
          out = { values: { public_url: publicUrl }, warnings: {} };
        } else if (c.path.endsWith('/pairing')) out = { token: KEY, url: publicUrl };
        else out = { ok: true };
      }
      return new Response(JSON.stringify(out ?? {}), { status: a?.status ?? 200, headers: { 'Content-Type': 'application/json' } });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const of = (method: string, tail: string) => calls.filter((c) => c.method === method && c.path.endsWith(tail));

describe('the pure parts', () => {
  test.each([undefined, null, 'x', 4, [], {}, { values: 7 }, { values: { public_url: 9 }, warnings: 'x' }])('junk settings %j: no address, no crash', (raw) => {
    expect(normalizeAddress(raw)).toEqual({ url: '', warning: '' });
  });
  test('an address is checked before it is sent', () => {
    expect(checkAddress('  ')).toEqual({ url: '' });
    expect(checkAddress('forecast.example.com/')).toEqual({ url: 'https://forecast.example.com' });
    expect(checkAddress('http://10.0.0.5:8787')).toEqual({ url: 'http://10.0.0.5:8787' });
    for (const bad of ['my server', 'ftp://x.example.com', 'https://user:pw@x.example.com', 'https://', 'x'.repeat(400)]) expect(checkAddress(bad)).toHaveProperty('problem');
  });
  test.each([undefined, null, 'x', [], {}, { token: 5 }, { token: '' }, { token: 'two words' }, { token: 'x'.repeat(400) }])('junk key answer %j shows no key', (raw) => {
    expect(normalizeKey(raw)).toHaveProperty('hidden');
  });
  test('a device session is told why there is no key', () => {
    expect(normalizeKey({ token: null, device: true })).toEqual({ hidden: KEY_DEVICE });
    expect(normalizeKey({ token: KEY })).toEqual({ key: KEY });
  });
  test('backup passwords: 8 or more, typed the same twice, or off', () => {
    expect(passwordProblem(false, '', 'x')).toBe('');
    expect(passwordProblem(true, 'short', 'short')).toMatch(/at least 8/);
    expect(passwordProblem(true, 'long enough', 'long enoug')).toMatch(/don’t match/);
    expect(passwordProblem(true, 'x'.repeat(2000), 'x'.repeat(2000))).toMatch(/too long/);
    expect(passwordProblem(true, 'long enough', 'long enough')).toBe('');
  });
  test('the file to restore: none, empty, too large', () => {
    expect(fileProblem(null)).toMatch(/Choose/);
    expect(fileProblem({ size: 0 })).toMatch(/empty/);
    expect(fileProblem({ size: NaN })).toMatch(/empty/);
    expect(fileProblem({ size: MAX_BACKUP_BYTES + 1 })).toMatch(/too large/);
    expect(fileProblem({ size: 10 })).toBe('');
  });
  test('the download name comes from the server only when it is a plain file name', () => {
    expect(backupName('attachment; filename="chf-backup-20260101.tar.gz"', false)).toBe('chf-backup-20260101.tar.gz');
    expect(backupName('attachment; filename="../../etc/passwd"', true)).toBe('cheaphunter-forecast-backup.enc');
    expect(backupName(null, false)).toBe('cheaphunter-forecast-backup.tar.gz');
  });
  test('the password header is base64 of UTF-8', () => {
    expect(b64('')).toBe('');
    expect(atob(b64('pässword 1'))).toBe(String.fromCharCode(...new TextEncoder().encode('pässword 1')));
  });
  test('a refused restore says why, and that nothing changed', () => {
    expect(restoreProblem(400, { password: 'needed' })).toMatch(/protected with a password/);
    expect(restoreProblem(400, { password: 'wrong' })).toMatch(/isn’t right/);
    expect(restoreProblem(400, { detail: 'This is not a backup file.' })).toBe('Couldn’t restore: This is not a backup file. Nothing on this server was changed.');
    for (const junk of [null, 'x', [], { detail: 5 }]) expect(restoreProblem(500, junk)).toMatch(/HTTP 500.*Nothing on this server was changed/);
    expect(restoreProblem(401, {})).toMatch(/signed out/);
  });
  test('both screens are in the menu with their own pages', () => {
    expect(sectionRoute('settings/sharing')).toBe('/settings/sharing');
    expect(sectionRoute('settings/backup')).toBe('/settings/backup');
    expect(SERVER_SECTIONS.filter((s) => (s as any).to === '/settings/sharing' || (s as any).to === '/settings/backup')).toHaveLength(2);
    expect(ACCESS_ROUTES).toContain('GET /web/api/pairing');
  });
});

describe('Sharing & access', () => {
  const open = async () => {
    const w = mount(SharingPage);
    await flushPromises();
    return w;
  };
  test('opening it never asks for the key; Show asks, Hide and leaving forget it', async () => {
    const w = await open();
    expect(of('GET', '/pairing')).toHaveLength(0);
    expect(w.html()).not.toContain(KEY);
    await w.get('[data-test=key-show]').trigger('click');
    await flushPromises();
    expect(w.get('[data-test=key]').text()).toBe(KEY);
    expect(of('GET', '/pairing')[0].headers['X-CheapHunter-Shell']).toBe('1');
    await w.get('[data-test=key-copy]').trigger('click');
    await flushPromises();
    expect(copyText).toHaveBeenCalledWith(KEY);
    await w.get('[data-test=key-show]').trigger('click');
    expect(w.find('[data-test=key]').exists()).toBe(false);
    await w.get('[data-test=key-show]').trigger('click');
    await flushPromises();
    expect(w.find('[data-test=key]').exists()).toBe(true);
    leave();
    await flushPromises();
    expect(w.html()).not.toContain(KEY);
    expect(JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })).not.toContain(KEY);
  });
  test('a device session, junk and an error show a reason, never a key', async () => {
    for (const a of [{ body: { token: null, device: true } }, { body: 'junk' }, { status: 500, body: {} }]) {
      answer = (c) => (c.path.endsWith('/pairing') ? a : undefined);
      const w = await open();
      await w.get('[data-test=key-show]').trigger('click');
      await flushPromises();
      expect(w.find('[data-test=key]').exists()).toBe(false);
      expect(w.get('[data-test=key-note]').text().length).toBeGreaterThan(10);
      w.unmount();
    }
  });
  test('a new key asks first; Cancel sends nothing; yes rotates once', async () => {
    const w = await open();
    await w.get('[data-test=key-new]').trigger('click');
    expect(w.get('[data-test=key-ask]').text()).toMatch(/signs out every phone/);
    await w.get('[data-test=key-new-no]').trigger('click');
    expect(of('POST', '/pairing/rotate')).toHaveLength(0);
    await w.get('[data-test=key-new]').trigger('click');
    await w.get('[data-test=key-new-yes]').trigger('click');
    await flushPromises();
    expect(of('POST', '/pairing/rotate')).toHaveLength(1);
    expect(w.get('[data-test=key-note]').text()).toMatch(/New access key made/);
    expect(w.find('[data-test=key-ask]').exists()).toBe(false);
  });
  test('a key set where the server is installed: the server’s reason is shown', async () => {
    answer = (c) => (c.path.endsWith('/rotate') ? { status: 409, body: { detail: 'the key is set in the server’s install settings; change it there' } } : undefined);
    const w = await open();
    await w.get('[data-test=key-new]').trigger('click');
    await w.get('[data-test=key-new-yes]').trigger('click');
    await flushPromises();
    expect(w.get('[data-test=key-note]').text()).toMatch(/No new key: the key is set in the server’s install settings/);
  });
  test('the address: a bad one is not sent, a good one is saved, the server’s warning shows', async () => {
    const w = await open();
    const box = w.get('[data-test=address]');
    expect((box.element as HTMLInputElement).value).toBe('https://forecast.example.com');
    await box.setValue('my server');
    await w.get('[data-test=address-form]').trigger('submit');
    await flushPromises();
    expect(of('PUT', '/admin/settings')).toHaveLength(0);
    expect(w.get('[data-test=address-problem]').text()).toMatch(/no spaces/);
    answer = (c) => (c.method === 'PUT' ? { body: { values: { public_url: 'http://cabin.example.com' }, warnings: { public_url: 'This address is not encrypted.' } } } : undefined);
    await box.setValue('http://cabin.example.com/');
    await w.get('[data-test=address-form]').trigger('submit');
    await flushPromises();
    expect(of('PUT', '/admin/settings')[0].body).toEqual({ public_url: 'http://cabin.example.com' });
    expect(w.get('[data-test=address-warning]').text()).toBe('This address is not encrypted.');
    expect(w.get('[data-test=address-note]').text()).toBe('Saved.');
    answer = (c) => (c.method === 'PUT' ? { status: 400, body: { detail: 'public_url: that address can’t be used' } } : undefined);
    await box.setValue('https://other.example.com');
    await w.get('[data-test=address-form]').trigger('submit');
    await flushPromises();
    expect(w.get('[data-test=address-problem]').text()).toBe('Not saved. that address can’t be used');
  });
  test('the rows go to share keys and Connect; a failed load says so', async () => {
    answer = (c) => (c.path.endsWith('/admin/settings') ? { status: 500, body: {} } : undefined);
    const w = await open();
    expect(w.get('[data-test=sharing-error]').text().length).toBeGreaterThan(5);
    expect(w.find('[data-test=address-form]').exists()).toBe(false);
    await w.get('[data-test=sharing-keys]').trigger('click');
    await w.get('[data-test=sharing-connect]').trigger('click');
    expect(push.mock.calls.map((c) => c[0])).toEqual(['/forecast/share', '/settings/phone']);
  });
});

describe('Backup & restore', () => {
  const pick = async (w: ReturnType<typeof mount>, f: File | null) => {
    const el = w.get('[data-test=restore-file]');
    Object.defineProperty(el.element, 'files', { value: f ? [f] : [], configurable: true });
    await el.trigger('change');
  };
  beforeEach(() => {
    (URL as any).createObjectURL = vi.fn(() => 'blob:made-up');
    (URL as any).revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  test('a weak or mistyped password makes no request', async () => {
    const w = mount(BackupPage);
    await w.get('[data-test=backup-form]').trigger('submit');
    expect(w.get('[data-test=backup-problem]').text()).toMatch(/at least 8/);
    await w.get('[data-test=backup-pass]').setValue('long enough');
    await w.get('[data-test=backup-pass2]').setValue('long enouhg');
    await w.get('[data-test=backup-form]').trigger('submit');
    expect(w.get('[data-test=backup-problem]').text()).toMatch(/don’t match/);
    expect(of('POST', '/admin/backup')).toHaveLength(0);
  });
  test('a protected backup: the password goes in the body, the file is saved, the boxes are cleared', async () => {
    answer = (c) => (c.path.endsWith('/admin/backup') ? { raw: 'backup-bytes', headers: { 'content-disposition': 'attachment; filename="chf-backup.enc"' } } : undefined);
    const w = mount(BackupPage);
    await w.get('[data-test=backup-pass]').setValue('long enough');
    await w.get('[data-test=backup-pass2]').setValue('long enough');
    await w.get('[data-test=backup-form]').trigger('submit');
    await flushPromises();
    const sent = of('POST', '/admin/backup');
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toEqual({ password: 'long enough' });
    expect(sent[0].path).not.toContain('long');
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
    expect(w.get('[data-test=backup-note]').text()).toMatch(/Saved as chf-backup.enc.*remember its password/);
    expect((w.get('[data-test=backup-pass]').element as HTMLInputElement).value).toBe('');
  });
  test('without a password: the warning shows and an empty password is sent', async () => {
    answer = (c) => (c.path.endsWith('/admin/backup') ? { raw: 'bytes' } : undefined);
    const w = mount(BackupPage);
    await w.get('[data-test=backup-protect]').trigger('click');
    expect(w.get('[data-test=backup-protect]').text()).toMatch(/anyone who gets this file can sign in/);
    expect(w.find('[data-test=backup-pass]').exists()).toBe(false);
    await w.get('[data-test=backup-form]').trigger('submit');
    await flushPromises();
    expect(of('POST', '/admin/backup')[0].body).toEqual({ password: '' });
    expect(w.get('[data-test=backup-note]').text()).toMatch(/cheaphunter-forecast-backup.tar.gz/);
  });
  test('a failed or empty backup says so and saves nothing', async () => {
    const w = mount(BackupPage);
    await w.get('[data-test=backup-protect]').trigger('click');
    for (const a of [{ status: 500, body: { detail: 'The disk is full.' } }, { raw: '' }]) {
      answer = (c) => (c.path.endsWith('/admin/backup') ? a : undefined);
      await w.get('[data-test=backup-form]').trigger('submit');
      await flushPromises();
      expect(w.get('[data-test=backup-problem]').text()).toMatch(/Couldn’t make the backup/);
    }
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
  });
  test('restore: no file or an empty one never asks; a file asks first; Cancel sends nothing', async () => {
    const w = mount(BackupPage);
    await w.get('[data-test=restore-go]').trigger('click');
    expect(w.get('[data-test=restore-problem]').text()).toMatch(/Choose the backup file/);
    await pick(w, new File([], 'empty.tar.gz'));
    await w.get('[data-test=restore-go]').trigger('click');
    expect(w.get('[data-test=restore-problem]').text()).toMatch(/empty/);
    await pick(w, new File(['abc'], 'b.tar.gz'));
    await w.get('[data-test=restore-go]').trigger('click');
    expect(w.get('[data-test=restore-ask]').text()).toMatch(/replaces everything on this server/);
    await w.get('[data-test=restore-no]').trigger('click');
    expect(of('POST', '/admin/restore')).toHaveLength(0);
  });
  test('restore sends the file with the confirm and password headers, then says the server is restarting', async () => {
    answer = (c) => (c.path.endsWith('/admin/restore') ? { body: { ok: true, restarting: true } } : undefined);
    const w = mount(BackupPage);
    const f = new File(['abc'], 'b.enc');
    await pick(w, f);
    await w.get('[data-test=restore-pass]').setValue('pässword 1');
    await w.get('[data-test=restore-go]').trigger('click');
    await w.get('[data-test=restore-yes]').trigger('click');
    await flushPromises();
    const sent = of('POST', '/admin/restore');
    expect(sent).toHaveLength(1);
    expect(sent[0].headers['X-Restore-Confirm']).toBe('replace-everything');
    expect(sent[0].headers['X-Backup-Password']).toBe(b64('pässword 1'));
    expect(sent[0].headers['X-CheapHunter-Shell']).toBe('1');
    expect(sent[0].body).toBe(f);
    expect(w.get('[data-test=restore-done]').text()).toMatch(/restarting/);
    expect(w.find('[data-test=restore-file]').exists()).toBe(false);
  });
  describe('after a restore', () => {
    const clock = () => {
      let t = 0;
      return { now: () => t, wait: async (ms: number) => void (t += ms), at: () => t };
    };
    test('back only after the server went away and answers again; too quick a restart to see: after 30 seconds', async () => {
      const c = clock();
      const up = [true, true, false, false, true];
      expect(await serverBack('', async () => up.shift()!, c.wait, c.now)).toBe(true);
      expect(up).toHaveLength(0);
      const d = clock();
      expect(await serverBack('', async () => true, d.wait, d.now)).toBe(true);
      expect(d.at()).toBeGreaterThan(30000);
      // a server that says which run it is: back at once when it's another one, still 30 seconds when it's the same
      const f = clock();
      const runs = ['a1', 'a1', 'b2'];
      expect(await serverBack('a1', async () => runs.shift()!, f.wait, f.now)).toBe(true);
      expect(f.at()).toBe(4500);
      const g = clock();
      expect(await serverBack('a1', async () => 'a1', g.wait, g.now)).toBe(true);
      expect(g.at()).toBeGreaterThan(30000);
      const h = clock(); // one side doesn't say: nothing to go by
      expect(await serverBack('', async () => 'b2', h.wait, h.now)).toBe(true);
      expect(h.at()).toBeGreaterThan(30000);
      const e = clock();
      expect(await serverBack('', async () => false, e.wait, e.now)).toBe(false);
    });
    const restore = async (body: object, alive: boolean[]) => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
      const go = vi.spyOn(reopen, 'go').mockImplementation(() => {});
      answer = (c) => (c.path.endsWith('/admin/restore') ? { body } : c.path.endsWith('/health') ? { status: (alive.length > 1 ? alive.shift() : alive[0]) ? 200 : 502 } : undefined);
      const w = mount(BackupPage);
      await pick(w, new File(['abc'], 'b.tar.gz'));
      await w.get('[data-test=restore-go]').trigger('click');
      await w.get('[data-test=restore-yes]').trigger('click');
      await vi.waitFor(() => expect(w.find('[data-test=restore-done]').exists()).toBe(true));
      return { w, go };
    };
    afterEach(() => vi.useRealTimers());
    test.each([
      ['another key in the backup', { ok: true, restarting: true, token_changes: true }, /by itself in a moment\. Sign in with the admin access key of the server the backup came from/, /running with the backup.*server the backup came from/],
      ['the same key', { ok: true, restarting: true, token_changes: false }, /by itself in a moment\.$/, /^$/],
      ['an older server that doesn’t say', { ok: true, restarting: true }, /If it asks you to sign in: sign in with the admin access key/, /server the backup came from/],
    ])('%s: the page opens again by itself, with the right key named', async (_n, body, said, note) => {
      const { w, go } = await restore(body, [false, true]);
      expect(w.get('[data-test=restore-done] .ok').text()).toMatch(said);
      expect(w.find('[data-test=restore-waiting]').exists()).toBe(true);
      expect(go).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(5000);
      expect(go).toHaveBeenCalledTimes(1);
      expect(go.mock.calls[0][0]).toMatch(note);
    });
    test('it never comes back: says what to do, and Check again goes on', async () => {
      const alive = [false];
      const { w, go } = await restore({ ok: true, restarting: true, token_changes: true }, alive);
      await vi.advanceTimersByTimeAsync(190000);
      expect(w.get('[data-test=restore-late]').text()).toMatch(/restart it/);
      expect(go).not.toHaveBeenCalled();
      alive.push(true);
      await w.get('[data-test=restore-check]').trigger('click');
      await vi.advanceTimersByTimeAsync(5000);
      expect(go).toHaveBeenCalledTimes(1);
    });
    test('a server that can’t restart itself: says to restart it, and nothing waits', async () => {
      const { w, go } = await restore({ ok: true, restarting: false, token_changes: true }, [true]);
      expect(w.get('[data-test=restore-done]').text()).toMatch(/Restart the server to finish/);
      await vi.advanceTimersByTimeAsync(60000);
      expect(go).not.toHaveBeenCalled();
    });
  });
  test('opened from setup: only the restore, and the way back', async () => {
    where.query = { from: 'setup' };
    const w = mount(BackupPage);
    expect(w.find('[data-test=backup-form]').exists()).toBe(false);
    expect(w.find('[data-test=backup-merge]').exists()).toBe(false);
    await w.get('[data-test=restore-back]').trigger('click');
    expect(back).toHaveBeenCalled();
    where.query = {};
  });
  test.each([
    [{ status: 400, body: { password: 'needed' } }, /protected with a password/],
    [{ status: 400, body: { password: 'wrong' } }, /isn’t right/],
    [{ status: 400, body: { detail: 'This is not a backup file.' } }, /not a backup file. Nothing on this server was changed/],
    [{ status: 200, body: 'junk' }, /Nothing on this server was changed/],
    [{ status: 200, raw: '<html>' }, /Nothing on this server was changed/],
  ])('a refused restore %#: the reason shows and the form stays to try again', async (a, said) => {
    answer = (c) => (c.path.endsWith('/admin/restore') ? a : undefined);
    const w = mount(BackupPage);
    await pick(w, new File(['abc'], 'b.enc'));
    await w.get('[data-test=restore-go]').trigger('click');
    await w.get('[data-test=restore-yes]').trigger('click');
    await flushPromises();
    expect(w.get('[data-test=restore-problem]').text()).toMatch(said);
    expect(w.find('[data-test=restore-go]').exists()).toBe(true);
    expect(w.find('[data-test=restore-done]').exists()).toBe(false);
  });
});
