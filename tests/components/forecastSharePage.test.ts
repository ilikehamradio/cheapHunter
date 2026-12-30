// The "Share with someone" screen (admin pairing): make a key, see it once (QR, Copy, Share sheet), the web page's
// words and big rows (Best times to hunt, Which days animals came and its state-law notice and confirm, Trail-camera
// photos: the server's short note accepted once on this page, or on an older server the web page), Which places?, edit, remake (a lost key), revoke, restore and delete with a confirm, and nothing
// for a share key. All made up.
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';

const alerts = vi.hoisted(() => [] as { header?: string; message?: string; buttons?: unknown[] }[]);
const answer = vi.hoisted(() => ({ role: 'confirm' as string }));
const shared = vi.hoisted(() => ({ texts: [] as string[], copied: [] as string[], opened: [] as string[] }));
vi.mock('@ionic/vue', () => ({
  useIonRouter: () => ({ push: vi.fn(), navigate: vi.fn(), back: vi.fn(), canGoBack: () => false }),
  alertController: {
    create: vi.fn(async (o: { header?: string; message?: string; buttons?: unknown[] }) => {
      alerts.push(o);
      const confirm = (o.buttons ?? []).length > 1;
      return { present: async () => {}, onDidDismiss: async () => ({ role: confirm ? answer.role : 'cancel' }) };
    }),
  },
  toastController: { create: vi.fn(async () => ({ present: async () => {} })) },
  actionSheetController: { create: vi.fn() },
}));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));
vi.mock('../../src/lib/platform/share', () => ({
  shareText: vi.fn(async (t: string) => (shared.texts.push(t), 'shared')),
  copyText: vi.fn(async (t: string) => void shared.copied.push(t)),
  openExternal: vi.fn(async (u: string) => (shared.opened.push(u), true)),
}));

import { ACTIVITY_NOTICE, endHostSessionForTests, forecastServer, parsePairing, useHostSession } from '../../src/lib/forecastServer';
import ForecastSharePage from '../../src/views/ForecastSharePage.vue';

const URL_ = 'https://forecast.example.com';
const NEW_KEY = 'chs_made-up-share-key-for-tests';
type Key = { key_id: number; label: string; scopes: string[]; properties: number[] | null; cameras: string[] | null; created_at: string; last_used_at: string | null; revoked_at?: string | null };
let keys: Key[] = [];
// The server's photos note (a once-per-server server); null: an older server with its per-key warning only
const NOTE = {
  version: 2, title: 'Sharing trail-camera photos',
  text: "Some states limit sharing trail-camera photos and recent game sightings for hunting. Who you share with, and following your state's rules, is up to you: check your state's regulations.",
  accept: 'I understand: sharing is my choice and my responsibility.',
  once: 'You accept this once for this server.', points: ['Not legal advice.', 'Revoke the key to stop it.'],
};
const server = { note: null as null | typeof NOTE, accepted: null as null | { version: number; at: string; by: string } };
const sent: { method: string; path: string; body?: any }[] = [];

beforeEach(() => {
  alerts.length = 0;
  answer.role = 'confirm';
  shared.texts.length = shared.copied.length = shared.opened.length = 0;
  sent.length = 0;
  server.note = null;
  server.accepted = null;
  keys = [{ key_id: 1, label: 'Hunting buddy', scopes: ['forecast'], properties: null, cameras: null, created_at: '2026-12-01T08:00:00', last_used_at: null }];
  forecastServer.loaded = true;
  forecastServer.blocked = null;
  forecastServer.pairing = { url: URL_, token: 'test-admin-token', role: 'admin', pairedAt: 1 };
  (globalThis as any).fetch = vi.fn(async (url: string, init: any = {}) => {
    const path = new URL(url).pathname;
    const body = init.body ? JSON.parse(init.body) : undefined;
    const method = init.method ?? 'GET';
    sent.push({ method, path, body });
    const res = (status: number, b?: any) => ({ ok: status < 400, status, json: async () => b });
    if (path === '/api/v1/properties')
      return res(200, [
        { property_id: 1, name: 'Gila ridge', cameras: [{ camera: 'cam-a', name: 'Creek crossing' }, { camera: 'cam-b', name: 'Saddle' }] },
        { property_id: 2, name: 'West Fork', cameras: [{ camera: 'cam-c', name: 'Water hole' }] },
      ]);
    if (path === '/api/v1/share-keys' && method === 'GET')
      return res(200, {
        scopes: { forecast: 'F', activity: 'A' }, activity_notice: ACTIVITY_NOTICE, keys,
        ...(server.note ? { photos_disclaimer: server.note, photos_accepted: server.accepted } : { photos_disclaimer: { version: 1, title: 'Read this first', points: ['x'], accept: 'I have read this.' } }),
      });
    // photos before the server's acceptance need photos_ack in this version: 422 otherwise, like the server
    if (path.startsWith('/api/v1/share-keys') && (method === 'POST' || method === 'PATCH') && body?.scopes?.includes('photos') && server.note && !server.accepted) {
      if (body.photos_ack?.accept !== true || body.photos_ack.version !== server.note.version)
        return res(422, { detail: `photos are turned on only after you accept the note about sharing trail-camera photos, once for this server (version ${server.note.version})` });
      server.accepted = { version: body.photos_ack.version, at: '2026-12-22T08:00:00', by: 'owner' };
    }
    if (path === '/api/v1/share-keys' && method === 'POST') {
      const k = { key_id: 2, ...body, created_at: '2026-12-20T08:00:00', last_used_at: null };
      keys = [...keys, k];
      return res(201, { ...k, token: NEW_KEY, pairing: { v: 1, kind: 'cheaphunter-forecast', url: URL_, token: NEW_KEY, role: 'share' }, qr_svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' });
    }
    const m = /^\/api\/v1\/share-keys\/(\d+)$/.exec(path);
    if (m && method === 'PATCH') {
      keys = keys.map((k) => (k.key_id === +m[1] ? { ...k, ...body } : k));
      return res(200, keys.find((k) => k.key_id === +m[1]));
    }
    const a = /^\/api\/v1\/share-keys\/(\d+)\/(revoke|restore|rotate)$/.exec(path);
    if (a && method === 'POST') {
      const id = +a[1];
      if (a[2] === 'rotate') {
        const k = keys.find((x) => x.key_id === id)!;
        return res(200, { ...k, token: 'chs_remade-key-for-tests', pairing: { v: 1, kind: 'cheaphunter-forecast', url: URL_, token: 'chs_remade-key-for-tests', role: 'share' }, qr_svg: null });
      }
      keys = keys.map((k) => (k.key_id === id ? { ...k, revoked_at: a[2] === 'revoke' ? '2026-12-21T08:00:00' : null } : k));
      return res(200, keys.find((k) => k.key_id === id));
    }
    if (m && method === 'DELETE') {
      keys = keys.filter((k) => k.key_id !== +m[1]);
      return res(204);
    }
    return res(404, {});
  });
});

const mounted: { unmount: () => void }[] = [];
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()));

async function show() {
  const w = mount(ForecastSharePage);
  mounted.push(w);
  await flushPromises();
  return w;
}
type W = Awaited<ReturnType<typeof show>>;
const button = (w: W, title: string) => w.findAll('button').find((b) => b.text() === title);
const switchFor = (w: W, label: string, nth = 0) => w.findAll(`input[aria-label="${label}"]`)[nth];
const FORECAST = 'Best times to hunt', ACTIVITY = 'Which days animals came', PHOTOS = 'Trail-camera photos', MAKE = 'Make a key to send';

test('make a key for someone: Best times to hunt on, the rest off by default; shown once with QR, Copy and Share', async () => {
  const w = await show();
  expect(w.text()).toContain('Hunting buddy');
  expect(w.text()).toContain('not used yet');
  expect((switchFor(w, FORECAST).element as HTMLInputElement).checked).toBe(true);
  expect((switchFor(w, ACTIVITY).element as HTMLInputElement).checked).toBe(false);
  expect((switchFor(w, PHOTOS).element as HTMLInputElement).checked).toBe(false);
  expect(w.text()).toContain("What can they see?");
  expect(w.text()).toContain("Buddy's name");
  expect((w.find('[data-test="places"]').element as HTMLSelectElement).value).toBe('all');
  expect(button(w, MAKE)!.attributes('disabled')).toBeDefined(); // no label yet
  await w.find('#new-label').setValue('Neighbor');
  await button(w, MAKE)!.trigger('click');
  await flushPromises();
  expect(sent.find((s) => s.method === 'POST')?.body).toEqual({ label: 'Neighbor', scopes: ['forecast'], properties: null, cameras: null });
  expect(w.text()).toContain('This key is shown only now');
  expect(w.text()).toContain("can't be shown again");
  expect(w.find('img.qr').attributes('src')).toMatch(/^data:image\/svg\+xml/);
  await button(w, 'Share…')!.trigger('click');
  await button(w, 'Copy')!.trigger('click');
  await flushPromises();
  expect(shared.texts[0]).toContain(NEW_KEY);
  // Copy: only the pairing JSON, no steps around it; it still pairs when pasted
  expect(JSON.parse(shared.copied[0])).toMatchObject({ kind: 'cheaphunter-forecast', token: NEW_KEY, role: 'share' });
  expect(shared.texts[0].endsWith(`\n\n${shared.copied[0]}`)).toBe(true);
  expect(parsePairing(shared.copied[0]).token).toBe(NEW_KEY);
  // Done asks, then the key is gone from the screen
  await button(w, 'Done')!.trigger('click');
  await flushPromises();
  expect(w.text()).not.toContain('This key is shown only now');
  expect(w.html()).not.toContain(NEW_KEY);
});

test('turning Which days animals came on shows the state-law notice and needs a confirm', async () => {
  const w = await show();
  answer.role = 'cancel';
  await switchFor(w, ACTIVITY).setValue(true);
  await flushPromises();
  expect(alerts.at(-1)?.message).toContain(ACTIVITY_NOTICE);
  expect((switchFor(w, ACTIVITY).element as HTMLInputElement).checked).toBe(false);
  answer.role = 'confirm';
  await switchFor(w, ACTIVITY).setValue(true);
  await flushPromises();
  expect((switchFor(w, ACTIVITY).element as HTMLInputElement).checked).toBe(true);
  expect(w.find('.law').text()).toBe(ACTIVITY_NOTICE);
  await w.find('#new-label').setValue('Neighbor');
  await button(w, MAKE)!.trigger('click');
  await flushPromises();
  expect(sent.find((s) => s.method === 'POST')?.body.scopes).toEqual(['forecast', 'activity']);
});

test('Which places?: one whole property, or Pick cameras… and single cameras', async () => {
  const w = await show();
  await w.find('#new-label').setValue('Neighbor');
  const opts = w.findAll('[data-test="places"] option').map((o) => o.text());
  expect(opts).toEqual(['All my places', 'Gila ridge', 'West Fork', 'Pick cameras…']);
  await w.find('[data-test="places"]').setValue('p2');
  expect(w.text()).not.toContain('Saddle');                          // no camera list for a whole property
  await button(w, MAKE)!.trigger('click');
  await flushPromises();
  expect(sent.find((s) => s.method === 'POST')?.body).toMatchObject({ properties: [2], cameras: null });
});

test('only chosen cameras', async () => {
  const w = await show();
  await w.find('#new-label').setValue('Neighbor');
  await w.find('[data-test="places"]').setValue('pick');
  await w.findAll('input[type="checkbox"]').find((c) => c.element.parentElement!.textContent!.includes('Saddle'))!.setValue(true);
  await button(w, MAKE)!.trigger('click');
  await flushPromises();
  expect(sent.find((s) => s.method === 'POST')?.body).toMatchObject({ properties: null, cameras: ['cam-b'] });
});

test('edit what a key can see; revoke keeps it listed, then restore or delete, each only after a confirm', async () => {
  const w = await show();
  await w.findAll('button').find((b) => b.text().includes('Hunting buddy'))!.trigger('click');
  await w.find('#k1-label').setValue('Hunting club');
  await button(w, 'Save changes')!.trigger('click');
  await flushPromises();
  expect(sent.find((s) => s.method === 'PATCH')).toMatchObject({ path: '/api/v1/share-keys/1', body: { label: 'Hunting club', scopes: ['forecast'] } });
  expect(w.text()).toContain('Hunting club');

  await w.findAll('button').find((b) => b.text().includes('Hunting club'))!.trigger('click');
  answer.role = 'cancel';
  await button(w, 'Revoke key')!.trigger('click');
  await flushPromises();
  expect(alerts.at(-1)?.header).toBe('Revoke the key for Hunting club?');
  expect(sent.some((s) => s.path.endsWith('/revoke'))).toBe(false);
  answer.role = 'confirm';
  await button(w, 'Revoke key')!.trigger('click');
  await flushPromises();
  expect(sent.find((s) => s.path.endsWith('/revoke'))).toMatchObject({ method: 'POST', path: '/api/v1/share-keys/1/revoke' });
  expect(w.text()).toContain('Revoked · Best times to hunt');                    // still listed, grayed
  expect(w.find('.keyrow.revoked').exists()).toBe(true);

  await w.findAll('button').find((b) => b.text().includes('Hunting club'))!.trigger('click');
  expect(button(w, 'Save changes')).toBeUndefined();
  await button(w, 'Restore')!.trigger('click');
  await flushPromises();
  expect(sent.find((s) => s.path.endsWith('/restore'))?.method).toBe('POST');
  expect(w.find('.keyrow.revoked').exists()).toBe(false);

  await w.findAll('button').find((b) => b.text().includes('Hunting club'))!.trigger('click');
  await button(w, 'Revoke key')!.trigger('click');
  await flushPromises();
  await w.findAll('button').find((b) => b.text().includes('Hunting club'))!.trigger('click');
  answer.role = 'cancel';
  await button(w, 'Delete')!.trigger('click');
  await flushPromises();
  expect(sent.some((s) => s.method === 'DELETE')).toBe(false);
  answer.role = 'confirm';
  await button(w, 'Delete')!.trigger('click');
  await flushPromises();
  expect(sent.find((s) => s.method === 'DELETE')?.path).toBe('/api/v1/share-keys/1');
  expect(w.text()).toContain("You aren't sharing with anyone yet");
});

test('a lost key: Make a new key asks first, then shows the new key once with Copy', async () => {
  const w = await show();
  await w.findAll('button').find((b) => b.text().includes('Hunting buddy'))!.trigger('click');
  answer.role = 'cancel';
  await button(w, 'Make a new key')!.trigger('click');
  await flushPromises();
  expect(alerts.at(-1)?.header).toBe('Make a new key for Hunting buddy?');
  expect(alerts.at(-1)?.message).toContain('stops working at once');
  expect(sent.some((s) => s.path.endsWith('/rotate'))).toBe(false);
  answer.role = 'confirm';
  await button(w, 'Make a new key')!.trigger('click');
  await flushPromises();
  expect(sent.find((s) => s.path.endsWith('/rotate'))).toMatchObject({ method: 'POST', path: '/api/v1/share-keys/1/rotate' });
  expect(w.find('h3.made').text()).toBe('New key made for Hunting buddy: the old one no longer works');
  expect(w.text()).toContain('This key is shown only now');
  await button(w, 'Copy')!.trigger('click');
  await flushPromises();
  expect(JSON.parse(shared.copied[0]).token).toBe('chs_remade-key-for-tests');
});

test('a new key says plainly it was made, and for whom', async () => {
  const seen: string[] = [];
  HTMLElement.prototype.scrollIntoView = function () {
    seen.push(this.className);
  };
  const w = await show();
  await w.find('#new-label').setValue('Neighbor');
  await button(w, MAKE)!.trigger('click');
  await flushPromises();
  expect(w.find('h3.made').text()).toBe('Key made for Neighbor');
  expect(seen).toEqual(['pad once']); // from the bottom of the form, up to the key
});

test('a share key on the server’s own pages: sign in on this browser, no words about pairing a phone', async () => {
  useHostSession({ url: URL_, token: 'chs_guest', role: 'share', pairedAt: 1 } as any);
  const w = await show();
  expect(w.get('[data-test="share-not-owner"]').text()).toMatch(/Only the server's owner.*this browser/);
  expect(w.text()).not.toMatch(/Pair this|this phone/);
  endHostSessionForTests();
});

test('a share-key pairing sees no share tools and calls nothing', async () => {
  forecastServer.pairing = { url: URL_, token: 'chs_guest', role: 'share', pairedAt: 1 };
  const w = await show();
  expect(button(w, MAKE)).toBeUndefined();
  expect(w.text()).toContain("Only the server's admin can share it");
  // names the place on the server's web page where that key is
  expect(w.text()).toContain('Settings › Sharing & access');
  expect(sent).toEqual([]);
  expect(w.text()).toContain("check your state's regulations");
});

test('the screen kept open while another key is paired: an admin access key now loads the keys; a guest key sees none', async () => {
  forecastServer.pairing = { url: URL_, token: 'chs_guest', role: 'share', pairedAt: 1 };
  const w = await show();
  expect(w.text()).toContain("Only the server's admin can share it");
  forecastServer.pairing = { url: URL_, token: 'test-admin-token', role: 'admin', pairedAt: 2 };
  await flushPromises();
  await flushPromises();
  expect(w.text()).toContain('Hunting buddy');
  expect(sent.filter((s) => s.method === 'GET' && s.path === '/api/v1/share-keys')).toHaveLength(1);
});

test("another server paired while a new key is on screen: that server's key and list are gone, the new server's asked for", async () => {
  const w = await show();
  await w.find('#new-label').setValue('Neighbor');
  await button(w, MAKE)!.trigger('click');
  await flushPromises();
  expect(w.text()).toContain('This key is shown only now');
  const asked = sent.filter((s) => s.method === 'GET' && s.path === '/api/v1/share-keys').length;
  keys = [];
  forecastServer.pairing = { url: 'https://other-forecast.example.com', token: 'other-admin-token', role: 'admin', pairedAt: 2 };
  await flushPromises();
  await flushPromises();
  expect(w.text()).not.toContain('This key is shown only now');
  expect(w.html()).not.toContain(NEW_KEY);
  expect(w.text()).not.toContain('Hunting buddy');
  expect(w.text()).not.toContain('Neighbor');
  expect(sent.filter((s) => s.method === 'GET' && s.path === '/api/v1/share-keys')).toHaveLength(asked + 1);
});

test("when the property list can't be loaded, the form says so instead of \"doesn't list properties\" (A30)", async () => {
  const real = (globalThis as any).fetch;
  (globalThis as any).fetch = vi.fn(async (url: string, init: any) => {
    if (new URL(url).pathname === '/api/v1/properties') throw new TypeError('Failed to fetch');
    return real(url, init);
  });
  const w = await show();
  expect(w.text()).toContain("Can't load your properties right now");
  expect(w.text()).not.toContain("This server doesn't list properties");
});

test('an older server (a per-key warning, no once-per-server note): checking photos points to the web page and leaves it off', async () => {
  const w = await show();
  answer.role = 'cancel';
  await switchFor(w, PHOTOS).setValue(true);
  await flushPromises();
  expect(alerts.at(-1)?.header).toBe('Turn on photos on the web page');
  expect(alerts.at(-1)?.message).toContain('photo-sharing warning');
  expect((switchFor(w, PHOTOS).element as HTMLInputElement).checked).toBe(false);
  expect(shared.opened).toEqual([]);
  answer.role = 'confirm';
  await switchFor(w, PHOTOS).setValue(true);
  await flushPromises();
  expect(shared.opened).toEqual([`${URL_}/#settings/sharing`]);    // the owner's own server, Sharing & access
  expect((switchFor(w, PHOTOS).element as HTMLInputElement).checked).toBe(false);
  await w.find('#new-label').setValue('Neighbor');
  await button(w, MAKE)!.trigger('click');
  await flushPromises();
  expect(sent.find((s) => s.method === 'POST')?.body.scopes).toEqual(['forecast']);
});

test('a key with photos keeps them when edited here; unchecking Which days animals came turns them off too', async () => {
  keys = [{ key_id: 1, label: 'Photo buddy', scopes: ['forecast', 'activity', 'photos'], properties: [1], cameras: null, created_at: '2026-12-01T08:00:00', last_used_at: null }];
  const w = await show();
  expect(w.text()).toContain('Best times to hunt, Which days animals came and Trail-camera photos · Gila ridge');
  await w.findAll('button').find((b) => b.text().includes('Photo buddy'))!.trigger('click');
  expect((switchFor(w, PHOTOS, 1).element as HTMLInputElement).checked).toBe(true);
  expect((w.find('#k1-places').element as HTMLSelectElement).value).toBe('p1');
  await w.find('#k1-label').setValue('Photo club');
  await button(w, 'Save changes')!.trigger('click');
  await flushPromises();
  expect(sent.find((s) => s.method === 'PATCH')?.body).toEqual({ label: 'Photo club', scopes: ['forecast', 'activity', 'photos'], properties: [1], cameras: null });
  sent.length = 0;
  await w.findAll('button').find((b) => b.text().includes('Photo club'))!.trigger('click');
  await switchFor(w, ACTIVITY, 1).setValue(false);
  await flushPromises();
  expect((switchFor(w, PHOTOS, 1).element as HTMLInputElement).checked).toBe(false);
  await button(w, 'Save changes')!.trigger('click');
  await flushPromises();
  expect(sent.find((s) => s.method === 'PATCH')?.body.scopes).toEqual(['forecast']);
});

const isOn = (w: W, label: string, nth = 0) => (switchFor(w, label, nth).element as HTMLInputElement).checked;

test('the short photos note, once per server: on the form, no dialog, brings the season log; Make needs its box', async () => {
  server.note = NOTE;
  const w = await show();
  expect(isOn(w, PHOTOS)).toBe(false);
  expect(w.find('[data-test="photos-note"]').exists()).toBe(false);
  await w.find('#new-label').setValue('Neighbor');
  await switchFor(w, PHOTOS).setValue(true);
  await flushPromises();
  expect(alerts).toEqual([]);                                         // nothing pops up, not even the season log's notice
  expect(isOn(w, PHOTOS)).toBe(true);
  expect(isOn(w, ACTIVITY)).toBe(true);
  const note = w.find('[data-test="photos-note"]');
  expect(note.text()).toContain(NOTE.text);                           // the server's words, as they are
  expect(note.text()).toContain(NOTE.accept);
  expect(note.find('details').text()).toContain('More about this');
  expect(note.find('details').text()).toContain('Not legal advice.');
  expect(w.text()).not.toContain(ACTIVITY_NOTICE);                    // the note stands in for it: asked once
  // Make without the box: said by the box, nothing sent
  await button(w, MAKE)!.trigger('click');
  await flushPromises();
  expect(sent.filter((x) => x.method === 'POST')).toEqual([]);
  expect(w.find('[data-test="photos-note"] [role="alert"]').text()).toContain('Check the box above');
  await w.find('[data-test="photos-ack"]').setValue(true);
  expect(w.find('[data-test="photos-note"] [role="alert"]').exists()).toBe(false);
  await button(w, MAKE)!.trigger('click');
  await flushPromises();
  expect(sent.find((x) => x.method === 'POST')?.body).toEqual({
    label: 'Neighbor', scopes: ['forecast', 'activity', 'photos'], properties: null, cameras: null, photos_ack: { accept: true, version: 2 },
  });
  // accepted for the server now: the next key's photos are a plain checkbox, with no note and no photos_ack
  await button(w, 'Done')!.trigger('click');
  await flushPromises();
  sent.length = 0;
  await w.find('#new-label').setValue('Cousin');
  await switchFor(w, PHOTOS).setValue(true);
  await flushPromises();
  expect(w.find('[data-test="photos-note"]').exists()).toBe(false);
  expect(w.text()).toContain('you accepted the note about sharing photos on');
  await button(w, MAKE)!.trigger('click');
  await flushPromises();
  expect(sent.find((x) => x.method === 'POST')?.body).toEqual({ label: 'Cousin', scopes: ['forecast', 'activity', 'photos'], properties: null, cameras: null });
});

test('unchecking photos or the season log hides the note and forgets its box', async () => {
  server.note = NOTE;
  const w = await show();
  await switchFor(w, PHOTOS).setValue(true);
  await flushPromises();
  await w.find('[data-test="photos-ack"]').setValue(true);
  await switchFor(w, ACTIVITY).setValue(false);
  await flushPromises();
  expect(isOn(w, PHOTOS)).toBe(false);
  expect(w.find('[data-test="photos-note"]').exists()).toBe(false);
  await switchFor(w, PHOTOS).setValue(true);
  await flushPromises();
  expect((w.find('[data-test="photos-ack"]').element as HTMLInputElement).checked).toBe(false);
});

test('an existing key gets photos with the note too; once accepted, off and on again asks nothing', async () => {
  server.note = NOTE;
  keys = [{ key_id: 1, label: 'Neighbor', scopes: ['forecast', 'activity'], properties: null, cameras: null, created_at: '2026-12-01T08:00:00', last_used_at: null }];
  const w = await show();
  await w.findAll('button').find((b) => b.text().includes('Neighbor'))!.trigger('click');
  await switchFor(w, PHOTOS, 1).setValue(true);
  await flushPromises();
  await w.find('#k1-photos-ack').setValue(true);
  await button(w, 'Save changes')!.trigger('click');
  await flushPromises();
  expect(sent.find((x) => x.method === 'PATCH')?.body).toMatchObject({ scopes: ['forecast', 'activity', 'photos'], photos_ack: { accept: true, version: 2 } });
  sent.length = 0;
  await w.findAll('button').find((b) => b.text().includes('Neighbor'))!.trigger('click');
  await switchFor(w, PHOTOS, 1).setValue(false);
  await switchFor(w, PHOTOS, 1).setValue(true);
  await flushPromises();
  expect(alerts.filter((a) => (a.buttons ?? []).length > 1)).toEqual([]);
  expect(w.find('[data-test="photos-note"]').exists()).toBe(false);
  await button(w, 'Save changes')!.trigger('click');
  await flushPromises();
  expect(sent.find((x) => x.method === 'PATCH')?.body).toEqual({ label: 'Neighbor', scopes: ['forecast', 'activity', 'photos'], properties: null, cameras: null });
});

test('a 422 (the note changed meanwhile): told why, the list is asked again and the new version is what gets accepted', async () => {
  server.note = NOTE;
  const w = await show();
  server.note = { ...NOTE, version: 3, text: 'A new note. Check your state\'s regulations.' };   // changed on the server after the page loaded
  await w.find('#new-label').setValue('Neighbor');
  await switchFor(w, PHOTOS).setValue(true);
  await flushPromises();
  await w.find('[data-test="photos-ack"]').setValue(true);
  await button(w, MAKE)!.trigger('click');
  await flushPromises();
  expect(alerts.at(-1)?.header).toBe("Couldn't make the key");
  expect(alerts.at(-1)?.message).toContain('accept the note');
  expect(keys.length).toBe(1);
  expect(sent.filter((x) => x.method === 'GET' && x.path === '/api/v1/share-keys').length).toBe(2);   // asked again
  expect(w.find('[data-test="photos-note"]').text()).toContain('A new note.');
  await w.find('[data-test="photos-ack"]').setValue(true);
  await button(w, MAKE)!.trigger('click');
  await flushPromises();
  expect(sent.filter((x) => x.method === 'POST').at(-1)?.body.photos_ack).toEqual({ accept: true, version: 3 });
  expect(keys.length).toBe(2);
});

test('a new note version on the server: keys show without photos and checking photos asks again', async () => {
  // what the server answers after its note's version went up: its acceptance no longer counts
  server.note = { ...NOTE, version: 3 };
  server.accepted = null;
  keys = [{ key_id: 1, label: 'Photo buddy', scopes: ['forecast', 'activity'], properties: null, cameras: null, created_at: '2026-12-01T08:00:00', last_used_at: null }];
  const w = await show();
  await w.findAll('button').find((b) => b.text().includes('Photo buddy'))!.trigger('click');
  expect(isOn(w, PHOTOS, 1)).toBe(false);
  await switchFor(w, PHOTOS, 1).setValue(true);
  await flushPromises();
  expect(w.find('[data-test="photos-note"]').exists()).toBe(true);
  await button(w, 'Save changes')!.trigger('click');
  await flushPromises();
  expect(sent.filter((x) => x.method === 'PATCH')).toEqual([]);
  await w.find('#k1-photos-ack').setValue(true);
  await button(w, 'Save changes')!.trigger('click');
  await flushPromises();
  expect(sent.find((x) => x.method === 'PATCH')?.body.photos_ack).toEqual({ accept: true, version: 3 });
});
