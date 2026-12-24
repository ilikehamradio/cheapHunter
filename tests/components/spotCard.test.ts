/** The selected spot's card and the "Which spot?" chooser on the map. Demo spots only. */
import { mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('@ionic/vue', () => ({ useIonRouter: () => router }));
const dialogs = vi.hoisted(() => ({ choose: vi.fn(async (..._a: unknown[]): Promise<string | null> => 'walk'), toast: vi.fn(), showAlert: vi.fn() }));
vi.mock('../../src/composables/dialogs', () => dialogs);
const shareSpot = vi.hoisted(() => vi.fn());
vi.mock('../../src/composables/shareSpot', () => ({ shareSpot }));
const openInMapApp = vi.hoisted(() => vi.fn());
vi.mock('../../src/composables/mapApp', () => ({ openInMapApp }));
const copyText = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../../src/lib/platform/share', () => ({ copyText }));

import SpotCard from '../../src/components/SpotCard.vue';
import SpotChooser from '../../src/components/SpotChooser.vue';
import { forecastServer } from '../../src/lib/forecastServer';
import { mapBus } from '../../src/lib/mapBus';
import { draftWaypoint, type Waypoint } from '../../src/lib/markups';
import { serverIdOf } from '../../src/lib/spotLink';

const URL_ = 'https://forecast.example.com';
const spot = (over: Partial<Waypoint> = {}): Waypoint => ({ ...draftWaypoint(-108.45, 33.3, 'stand', 'North blind'), id: 'wp1', facing: 45, ...over });
const btn = (w: ReturnType<typeof mount>, t: string) => w.get(`[data-test="${t}"]`);

beforeEach(() => {
  mapBus.reset();
  router.push.mockClear();
  dialogs.choose.mockClear();
  shareSpot.mockClear();
  openInMapApp.mockClear();
  copyText.mockClear();
  forecastServer.pairing = null;
});

describe('<SpotCard>', () => {
  test('icon, name, type and facing', () => {
    const w = mount(SpotCard, { props: { spot: spot() } });
    expect(w.text()).toContain('North blind');
    expect(w.text()).toContain('Tree Stand');
    expect(w.text()).toContain('NE · 45°');
  });
  test('Edit spot opens the edit page', async () => {
    const w = mount(SpotCard, { props: { spot: spot() } });
    await btn(w, 'spot-edit').trigger('click');
    expect(router.push).toHaveBeenCalledWith('/spot/wp1');
  });
  test('✕ Close emits close; Measure emits measure', async () => {
    const w = mount(SpotCard, { props: { spot: spot() } });
    await btn(w, 'spot-close').trigger('click');
    await btn(w, 'spot-measure').trigger('click');
    expect(w.emitted('close')).toHaveLength(1);
    expect(w.emitted('measure')).toHaveLength(1);
  });
  test('Navigate: pick a travel mode, then navigation starts (truck also opens the map app)', async () => {
    const w = mount(SpotCard, { props: { spot: spot() } });
    await btn(w, 'spot-nav').trigger('click');
    await vi.waitFor(() => expect(mapBus.navTarget).toMatchObject({ id: 'wp1', mode: 'walk', coord: [-108.45, 33.3] }));
    expect(openInMapApp).not.toHaveBeenCalled();
    dialogs.choose.mockResolvedValueOnce('truck');
    await btn(w, 'spot-nav').trigger('click');
    await vi.waitFor(() => expect(openInMapApp).toHaveBeenCalled());
    mapBus.setNavTarget(null);
    dialogs.choose.mockResolvedValueOnce(null);
    await btn(w, 'spot-nav').trigger('click');
    await Promise.resolve();
    expect(mapBus.navTarget).toBeNull();
  });
  test('Copy copies the coordinates; Share uses the usual share sheet', async () => {
    const s = spot();
    const w = mount(SpotCard, { props: { spot: s } });
    await btn(w, 'spot-copy').trigger('click');
    await vi.waitFor(() => expect(copyText).toHaveBeenCalledWith(expect.stringContaining('33.3')));
    await btn(w, 'spot-share').trigger('click');
    expect(shareSpot).toHaveBeenCalledWith(s);
  });
  test('Forecast: only for a linked camera spot with the admin access key', async () => {
    const cam = spot({ icon: 'camera', name: 'Creek camera', serverCamera: 'cam-a', serverId: serverIdOf({ url: URL_ }) });
    expect(mount(SpotCard, { props: { spot: cam } }).find('[data-test="spot-forecast"]').exists()).toBe(false);
    forecastServer.pairing = { url: URL_, token: 't', role: 'share' } as any;
    expect(mount(SpotCard, { props: { spot: cam } }).find('[data-test="spot-forecast"]').exists()).toBe(false);
    forecastServer.pairing = { url: URL_, token: 't', role: 'admin' } as any;
    expect(mount(SpotCard, { props: { spot: spot() } }).find('[data-test="spot-forecast"]').exists()).toBe(false);
    const w = mount(SpotCard, { props: { spot: cam } });
    await btn(w, 'spot-forecast').trigger('click');
    expect(router.push).toHaveBeenCalledWith('/forecast?camera=cam-a');
  });
});

describe('<SpotChooser>', () => {
  const spots = [spot({ id: 'a', icon: 'camera', name: 'Creek camera' }), spot({ id: 'b', icon: 'feeder', name: 'Corn feeder' })];
  test('lists the stacked spots; a tap picks one; Cancel cancels', async () => {
    const w = mount(SpotChooser, { props: { spots } });
    expect(w.text()).toContain('Which spot?');
    expect(w.text()).toContain('Creek camera');
    expect(w.text()).toContain('Trail Camera');
    expect(w.text()).toContain('Corn feeder');
    await btn(w, 'choose-b').trigger('click');
    expect(w.emitted('pick')![0]).toEqual([spots[1]]);
    await btn(w, 'chooser-cancel').trigger('click');
    expect(w.emitted('cancel')).toHaveLength(1);
  });
});

describe('taps never fall through to the map', () => {
  const host = (inner: unknown, props: Record<string, unknown>, onMap: () => void) =>
    defineComponent({ setup: () => () => h('div', { class: 'map', onClick: onMap, onPointerdown: onMap, onTouchstart: onMap, onMousedown: onMap }, [h(inner as any, props)]) });
  for (const [name, comp, props, sel] of [
    ['card', SpotCard, { spot: spot() }, ['spot-card', 'spot-edit', 'spot-close', 'spot-measure']],
    ['chooser', SpotChooser, { spots: [spot({ id: 'a' }), spot({ id: 'b' })] }, ['spot-chooser', 'choose-a', 'chooser-cancel']],
  ] as const) {
    test(name, async () => {
      const onMap = vi.fn();
      const w = mount(host(comp, props, onMap), { attachTo: document.body });
      for (const s of sel) for (const ev of ['click', 'pointerdown', 'mousedown', 'touchstart']) await w.get(`[data-test="${s}"]`).trigger(ev);
      expect(onMap).not.toHaveBeenCalled();
      w.unmount();
    });
  }
});
