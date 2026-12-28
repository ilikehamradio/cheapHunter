// The open photo's Share in a browser that wants a fresh tap ("Share now"): it's for the photo that's open, never another.
import { flushPromises, mount } from '@vue/test-utils';
const web = vi.hoisted(() => ({ files: [] as string[][], answer: 'again', toasts: [] as any[], hold: null as Promise<void> | null, fail: false }));
vi.mock('@ionic/vue', () => ({
  useBackButton: () => ({ unregister() {} }),
  toastController: {
    create: async (o: any) => {
      let end!: (x: object) => void;
      const over = new Promise<object>((r) => (end = r));
      const t = { message: o.message, up: true, present: async () => {}, dismiss: async (_: unknown, role?: string) => ((t.up = false), end({ role })), onDidDismiss: () => over };
      return web.toasts.push(t), t;
    },
  },
  alertController: {},
  actionSheetController: {},
}));
vi.mock('../../src/lib/platform/photoOut', async (o) => ({
  ...(await o<any>()),
  onPhone: () => false,
  browserShares: () => true,
  sweepCopies: async () => {},
  browserShare: async (f: File[]) => (web.files.push(f.map((x) => x.name)), web.answer),
  browserDownload: () => {},
}));
vi.mock('../../src/lib/platform/keepAwake', () => ({ keepScreenOn: async () => {} }));
vi.mock('../../src/lib/gallery', async (o) => ({
  ...(await o<any>()),
  getPhoto: async (_: number, kind: string, signal?: AbortSignal) => {
    if (kind === 'clean') {
      if (web.fail) throw new PhotoUnavailable('made-up trouble');
      if (web.hold) await Promise.race([web.hold, new Promise((_, no) => signal?.addEventListener('abort', () => no(new Error('aborted'))))]);
    }
    return { blob: new Blob(['x']), headers: {} };
  },
}));
import { PhotoUnavailable } from '../../src/lib/serverPhotos';
import { forecastServer } from '../../src/lib/forecastServer';
import { GalleryList, GalleryThumbs } from '../../src/lib/gallery';
import { closeJob, job } from '../../src/lib/galleryOut';
import { save } from '../../src/composables/galleryActions';
import GalleryViewer from '../../src/components/GalleryViewer.vue';

const photo = (id: number) => ({ id, ts: '2026-11-02T06:41:00', day: '2026-11-02', camera: 'a', w: null, h: null, size: 1 });
const el = (t: string) => document.querySelector<HTMLElement>(`[data-test="${t}"]`)!;
const settle = async () => (await flushPromises(), await new Promise((r) => setTimeout(r, 20)), await flushPromises());
const tap = async (t: string) => (el(t).click(), await settle());
let w: ReturnType<typeof mount>;
beforeEach(async () => {
  URL.createObjectURL = () => 'blob:x';
  URL.revokeObjectURL = () => {};
  closeJob();
  web.files.length = web.toasts.length = 0;
  Object.assign(web, { answer: 'again', hold: null, fail: false });
  forecastServer.loaded = true;
  forecastServer.pairing = { url: 'https://forecast.example.com', token: 't', role: 'admin', scopes: [] } as any;
  const list = new GalleryList({ days: [['2026-11-02', 2]], undated: 0 }, [], null, async () => ({ photos: [photo(1), photo(2)], next: null }) as any);
  await list.load('2026-11-02', 1);
  w = mount(GalleryViewer, { props: { list, thumbs: new GalleryThumbs(10), start: { key: '2026-11-02', i: 0 }, camera: () => 'a' }, attachTo: document.body });
  await settle();
});
afterEach(() => w.unmount());

test('the fresh tap shares the photo it was asked for', async () => {
  await tap('gallery-share');
  expect(el('gallery-share').textContent).toContain('Share now');
  web.answer = 'shared';
  await tap('gallery-share');
  expect([web.files.length, job.state]).toEqual([2, 'idle']);
});
test('the next photo: its own Share, and its own copy', async () => {
  await tap('gallery-share');
  await tap('gallery-next');
  expect(el('gallery-share').textContent!.trim()).toBe('Share');
  web.answer = 'shared';
  await tap('gallery-share');
  expect(web.files.at(-1)).toEqual(['trail-photo-2026-11-02-0641-2.jpg']);
});
test('closed: nothing is left waiting, and the next save isn’t told to wait', async () => {
  await tap('gallery-share');
  w.unmount();
  await settle();
  let started = false;
  await save([photo(1) as any], () => (started = true));
  expect([started, web.toasts.length]).toEqual([true, 0]);
});
test('a copy still coming when the next photo opens is dropped at once', async () => {
  web.hold = new Promise(() => {});
  await tap('gallery-share');
  expect(job.state).toBe('running');
  await tap('gallery-next');
  expect([job.state, web.files, el('gallery-share').textContent!.trim(), el('gallery-share').hasAttribute('disabled')]).toEqual(['idle', [], 'Share', false]);
});
test('Retry for the photo before goes when that photo does', async () => {
  web.fail = true;
  await tap('gallery-share');
  expect(web.toasts.map((t) => t.up)).toEqual([true]);
  await tap('gallery-next');
  expect(web.toasts[0].up).toBe(false);
  expect(job.state).toBe('idle');
});
