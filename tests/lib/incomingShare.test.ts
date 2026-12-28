/** What other apps share to the app: each share taken once, junk dropped, and each kind sent to the right screen. Made-up data. */
const phone = vi.hoisted(() => ({ platform: 'android', queue: [] as unknown[], poke: null as null | (() => void), pends: 0, http: null as null | ((o: any) => Promise<any>), read: null as null | ((o: any) => Promise<any>), asked: [] as any[] }));
vi.mock('@capacitor/core', async (orig) => {
  const real: any = await orig();
  return {
    ...real,
    Capacitor: { ...real.Capacitor, getPlatform: () => phone.platform },
    CapacitorHttp: { get: (o: any) => phone.http!(o) },
    registerPlugin: (name: string) =>
      name === 'IncomingLocation'
        ? { pending: async () => (phone.pends++, { data: phone.queue.shift() }), addListener: async (_e: string, cb: () => void) => ((phone.poke = cb), { remove: async () => {} }) }
        : name === 'PhotoPick'
          ? { readShared: (o: any) => (phone.asked.push(o), phone.read!(o)), addListener: async () => ({ remove: async () => {} }) }
          : real.registerPlugin(name),
  };
});
const dialogs = vi.hoisted(() => ({ toast: vi.fn(async () => {}) }));
vi.mock('../../src/composables/dialogs', () => dialogs);

import { flushPromises } from '@vue/test-utils';
import { findShort, openIncoming, openText, shared, sharedSpotPath, type ShareNav } from '../../src/lib/incomingLocation';
import { mapBus } from '../../src/lib/mapBus';
import { cleanIncoming, listenForIncoming } from '../../src/lib/platform/incoming';
import { sharedName } from '../../src/lib/sharedLocation';
import { addPhotos, lacksDate, receivePhotos, resetSharedPhotosForTests, sharedCount, sharedPhotos, takeShared } from '../../src/lib/sharedPhotos';
import { spotEditorOpened } from '../../src/lib/spotEdits';

const SEND = 'android.intent.action.SEND';
const VIEW = 'android.intent.action.VIEW';
const SELECT = 'android.intent.action.PROCESS_TEXT';
function fakeNav(at = '/') {
  const log: string[] = [];
  const nav: ShareNav & { log: string[]; at: string } = {
    log,
    at,
    path: () => nav.at,
    push: async (p) => void (log.push(`push ${p}`), (nav.at = p.split('?')[0])),
    replace: async (p) => void (log.push(`replace ${p}`), (nav.at = p.split('?')[0])),
    toMap: async () => void (log.push('map'), (nav.at = '/')),
  };
  return nav;
}
beforeEach(() => {
  Object.assign(phone, { platform: 'android', queue: [], poke: null, pends: 0, http: null, read: null, asked: [] });
  resetSharedPhotosForTests();
  mapBus.setSearchPin(null);
  dialogs.toast.mockClear();
});

describe('taking shares from the phone', () => {
  test('junk is dropped, numbers that make no sense are 0', () => {
    for (const x of [null, undefined, 5, 'x', [], {}, { kind: 'text' }, { kind: 'text', text: 5 }, { kind: 'file', text: 'x' }]) expect(cleanIncoming(x)).toBeNull();
    expect(cleanIncoming({ kind: 'text', text: 'hi', action: 7 })).toEqual({ kind: 'text', text: 'hi', action: '' });
    expect(cleanIncoming({ kind: 'photos', id: 'x', count: 3 })).toEqual({ kind: 'photos', id: null, count: 0, refused: 0, tooMany: 0, max: 0 });
    expect(cleanIncoming({ kind: 'photos', id: 2, count: -1, refused: 1.5, tooMany: NaN })).toMatchObject({ count: 0, refused: 0, tooMany: 0 });
  });

  test('everything waiting is taken in order, later ones as they come, each once', async () => {
    phone.queue = [{ kind: 'text', text: 'one', action: SEND }, 'junk', { kind: 'photos', id: 1, count: 2 }];
    const got: string[] = [];
    const stop = await listenForIncoming((i) => got.push(i.kind === 'text' ? i.text : `photos ${i.count}`));
    expect(got).toEqual(['one', 'photos 2']);
    phone.queue.push({ kind: 'text', text: 'two', action: SEND }, { kind: 'text', text: 'three', action: SEND });
    phone.poke!();
    phone.poke!();
    await flushPromises();
    expect(got).toEqual(['one', 'photos 2', 'two', 'three']);
    stop();
    phone.queue.push({ kind: 'text', text: 'late', action: SEND });
    phone.poke!();
    await flushPromises();
    expect(got).toHaveLength(4);
    expect(phone.queue).toHaveLength(1); // still on the phone for whoever listens next
  });

  test('web and iPhone: nothing is asked', async () => {
    phone.platform = 'web';
    await listenForIncoming(() => {});
    expect(phone.pends).toBe(0);
  });
});

describe('a shared place', () => {
  test.each([
    ['geo:33.30,-108.45', null],
    ['geo:0,0?q=33.30,-108.45(Ridge%20stand)', 'Ridge stand'],
    ['https://www.google.com/maps/search/?api=1&query=33.30%2C-108.45', null],
    ['Meet me at 33.3000, -108.4500', null],
    ['Ridge stand\nTree stand\n33.30, -108.45\nhttps://maps.google.com/?q=33.30,-108.45', 'Ridge stand'],
  ])('%s opens Add a spot, filled in', async (text, name) => {
    const nav = fakeNav();
    await openText(text, text.startsWith('geo') ? VIEW : SEND, nav);
    const q = new URLSearchParams({ lon: '-108.45', lat: '33.3', from: 'share', ...(name ? { name } : {}) });
    expect(nav.log).toEqual([`push /spot/new?${q}`]);
    expect(mapBus.searchPin).toBeNull();
  });

  test('selected text ("Cheap Hunter map") opens the map', async () => {
    const nav = fakeNav('/spots');
    await openText('33.30, -108.45', SELECT, nav);
    expect(nav.log).toEqual(['map']);
    expect(mapBus.searchPin!.coord).toEqual([-108.45, 33.3]);
  });

  test('an address is searched for', async () => {
    const nav = fakeNav();
    await openText('geo:0,0?q=Reserve, NM', VIEW, nav);
    expect(nav.log).toEqual(['push /search?q=Reserve%2C+NM']);
  });

  test.each([
    ['geo:0,0', 'none'],
    ['geo:95,-108.45', 'none'],
    ['geo:33.3,-190', 'none'],
    ['geo:abc', 'none'],
    ['see you at noon', 'none'],
    ['', 'empty'],
    ['  \n ', 'empty'],
    ['https://trailcam.example.com/photo/123', 'link'],
    ['Look at this buck https://trailcam.example.com/p?id=9', 'link'],
  ])('%j: the screen says %s', async (text, problem) => {
    const nav = fakeNav();
    await openText(text, SEND, nav);
    expect(nav.log).toEqual(['push /shared']);
    expect(shared.problem).toBe(problem);
    await openText(text, SEND, nav); // again: the same screen, not a second one on top
    expect(nav.log).toHaveLength(1);
  });

  test('a short link: found with signal, says so without, and Try again works; only that link is asked for', async () => {
    const nav = fakeNav();
    const asked: string[] = [];
    phone.http = async (o) => {
      asked.push(o.url);
      throw new Error('no signal');
    };
    await openText('Deer Camp\nhttps://maps.app.goo.gl/abc123', SEND, nav);
    expect([shared.problem, nav.log]).toEqual(['signal', ['push /shared']]);
    phone.http = async (o) => (asked.push(o.url), { url: 'https://www.google.com/maps/@33.30,-108.45,17z', data: '' });
    await findShort(nav);
    expect(nav.log[1]).toBe('replace /spot/new?lon=-108.45&lat=33.3&from=share&name=Deer+Camp');
    expect(asked).toEqual(['https://maps.app.goo.gl/abc123', 'https://maps.app.goo.gl/abc123']);
  });

  test('a short link that points nowhere says so; an answer after Back or after a newer share is dropped', async () => {
    const nav = fakeNav();
    phone.http = async () => ({ url: 'https://example.com/', data: '<p>hi</p>' });
    await openText('https://maps.app.goo.gl/abc', SEND, nav);
    expect(shared.problem).toBe('nowhere');
    let answer!: (v: unknown) => void;
    phone.http = () => new Promise((r) => (answer = r));
    const slow = openText('https://maps.app.goo.gl/slow', SEND, nav);
    await flushPromises();
    nav.at = '/';
    answer({ url: 'https://www.google.com/maps/@33.30,-108.45,17z' });
    await slow;
    expect(nav.at).toBe('/');
    const slow2 = openText('https://maps.app.goo.gl/slow2', SEND, nav);
    await flushPromises();
    await openText('36.07, -84.87', SEND, nav);
    const before = [...nav.log];
    answer({ url: 'https://www.google.com/maps/@33.30,-108.45,17z' });
    await slow2;
    expect(nav.log).toEqual(before);
  });

  test('a spot being edited is asked about first: kept, the share is dropped with a word; settled, it closes and the shared one opens', async () => {
    let answer = false;
    const close = spotEditorOpened({ settle: async () => answer });
    const nav = fakeNav('/spot/new');
    await openText('33.30, -108.45', SEND, nav);
    expect(nav.log).toEqual([]);
    expect(dialogs.toast).toHaveBeenCalledOnce();
    await openText('33.30, -108.45', SELECT, nav);
    expect(nav.log).toEqual([]);
    answer = true;
    const to = nav.toMap;
    nav.toMap = async () => (await to(), close());
    await openText('33.30, -108.45', SEND, nav);
    expect(nav.log).toEqual(['map', 'push /spot/new?lon=-108.45&lat=33.3&from=share']);
  });

  test('names: cleaned, cut, and never a link, coordinates or "Dropped pin"', () => {
    expect(sharedName('Ridge\u0000\u202e stand ')).toBe('Ridge stand');
    expect(sharedName('x'.repeat(500))).toHaveLength(80);
    expect(sharedName('Dropped pin')).toBeNull();
    expect(sharedName('33.30, -108.45')).toBeNull();
    expect(sharedName(null, 'Dropped pin\nhttps://maps.app.goo.gl/a')).toBeNull();
    expect(sharedName(null, 'https://a.example\nCamp')).toBeNull();
    expect(sharedName(null, 'see you there\n33.3000, -108.4500')).toBeNull();
    expect(sharedName(null, '')).toBeNull();
    expect(sharedSpotPath([-108.45, 33.3], 'A&B=#?')).toBe('/spot/new?lon=-108.45&lat=33.3&from=share&name=A%26B%3D%23%3F');
  });
});

describe('shared photos', () => {
  const P = (n: number, extra = {}) => ({ name: `IMG_${n}.JPG`, size: 1000 + n, mimeType: 'image/jpeg', path: `content://media/${n}`, ...extra });
  const come = (o: object) => ({ kind: 'photos' as const, id: 1, count: 0, refused: 0, tooMany: 0, max: 0, ...o });

  test('open Upload photos, once; already there, the screen stays', async () => {
    phone.read = async () => ({ files: [P(1)], unreadable: 0 });
    const nav = fakeNav('/more');
    await openIncoming(come({ count: 1 }), nav);
    await openIncoming(come({ count: 1, id: 2 }), nav);
    expect(nav.log).toEqual(['push /forecast/upload']);
    expect(phone.asked).toEqual([{ id: 1 }, { id: 2 }]);
  });

  test('a share with nothing in it says so', async () => {
    const nav = fakeNav();
    await openIncoming(come({ id: null }), nav);
    expect([shared.problem, nav.log]).toEqual(['empty', ['push /shared']]);
  });

  test('two shares add up without duplicates; unreadable, refused and missing ones are counted; taken once', async () => {
    phone.read = async ({ id }) => (id === 1 ? { files: [P(1), P(2, { noDate: true }), null, { name: '' }], unreadable: 1 } : { files: [P(2), P(3)], unreadable: 'x' });
    const a = receivePhotos(come({ count: 5, refused: 1 }));
    expect(sharedCount()).toBe(5);
    expect(takeShared()).toBeNull(); // still being read
    await a;
    await receivePhotos(come({ id: 2, count: 2 }));
    expect(sharedCount()).toBe(3);
    const b = takeShared()!;
    expect(b.files.map((f) => [f.name, f.noDate ?? false])).toEqual([['IMG_1.JPG', false], ['IMG_2.JPG', true], ['IMG_3.JPG', false]]);
    expect(b.unreadable).toBe(1 + 3);
    expect(takeShared()).toBeNull();
  });

  test('a read that fails counts them all as unreadable, and nothing is left "reading"', async () => {
    phone.read = async () => {
      throw new Error('That share was opened already.');
    };
    await receivePhotos(come({ count: 4 }));
    expect([sharedPhotos.reading, sharedPhotos.waiting.unreadable]).toEqual([0, 4]);
  });

  test('too many in one share', async () => {
    await receivePhotos(come({ id: null, tooMany: 2300, max: 2000 }));
    expect(takeShared()).toMatchObject({ files: [], tooMany: 2300, max: 2000 });
  });

  test('the same photo: by address, or by name and size; an unknown size never makes two photos one', () => {
    const f = (name: string, size: number, path: string) => ({ name, size, path });
    const r = addPhotos([f('a.jpg', 5, 'content://1')], [f('b.jpg', 9, 'content://1'), f('a.jpg', 5, 'content://2'), f('a.jpg', 6, 'content://3'), f('a.jpg', 0, 'content://4'), f('a.jpg', 0, 'content://5')]);
    expect(r.same).toBe(2);
    expect(r.list.map((x) => x.path)).toEqual(['content://1', 'content://3', 'content://4', 'content://5']);
  });

  test('no date: only when the phone found none, and the name does not carry one', () => {
    expect(lacksDate(P(1, { noDate: true }) as any)).toBe(true);
    expect(lacksDate(P(1))).toBe(false);
    expect(lacksDate({ name: '260114_064210_1_2_PH.jpg', size: 1, noDate: true })).toBe(false);
  });
});
