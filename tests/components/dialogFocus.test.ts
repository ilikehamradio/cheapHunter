// Keyboard and screen-reader handling of the app's own overlays (composables/dialogFocus.ts): the photo viewer, Link to
// forecast camera, the map's "Which spot?" chooser. The focus moves in on open, Tab stays inside a modal, Esc closes,
// and the focus goes back to what opened it. Also: the compass's screen-reader words start with the words it shows.
// The photos, cameras and spots are made up.
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, nextTick, ref } from 'vue';

vi.mock('@ionic/vue', () => ({ useBackButton: () => ({ unregister: () => {} }) }));
vi.mock('../../src/lib/serverPhotos', async (orig) => {
  const real = (await orig()) as any;
  class FakeUrls {
    get = () => new Promise<string>(() => {}); // the photo never finishes loading: no network in a test
    drop() {}
    clear() {}
  }
  return { ...real, PhotoUrls: FakeUrls };
});

import { focusables, useDialogFocus } from '../../src/composables/dialogFocus';
import CameraLinkPicker from '../../src/components/CameraLinkPicker.vue';
import PhotoViewer from '../../src/components/PhotoViewer.vue';
import SpotChooser from '../../src/components/SpotChooser.vue';
import { compassText } from '../../src/map/mapTurn';

const active = () => document.activeElement as HTMLElement | null;
const press = (key: string, shiftKey = false) => {
  const e = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true });
  (active() ?? document.body).dispatchEvent(e);
  return e;
};
/** A button outside the overlay that "opened" it, holding the focus before. */
function opener() {
  const b = document.createElement('button');
  b.textContent = 'Open';
  document.body.appendChild(b);
  b.focus();
  return b;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('photo viewer', () => {
  const items = [
    { id: 1, key: 'a', caption: 'Doe · 6:44 AM' },
    { id: 2, key: 'b', caption: 'Buck · 7:10 AM' },
  ];

  test('the focus moves to Close, Tab stays in the viewer, and the focus goes back on close', async () => {
    const from = opener();
    const w = mount(PhotoViewer, { props: { items, start: 0, guest: false }, attachTo: document.body });
    await flushPromises();
    const viewer = document.querySelector('[data-test="viewer"]') as HTMLElement;
    expect(viewer.getAttribute('aria-modal')).toBe('true');
    expect(active()?.getAttribute('data-test')).toBe('viewer-close');
    // round and round inside: never back to the page behind
    const inside = focusables(viewer);
    expect(inside.length).toBeGreaterThan(1);
    for (let i = 0; i < inside.length * 2; i++) {
      press('Tab');
      expect(viewer.contains(active())).toBe(true);
    }
    inside[0].focus();
    const back = press('Tab', true);
    expect(back.defaultPrevented).toBe(true);
    expect(active()).toBe(inside[inside.length - 1]);
    // a focus that lands behind the viewer (a script, a click) comes back in
    from.focus();
    expect(viewer.contains(active())).toBe(true);
    w.unmount();
    expect(active()).toBe(from);
  });

  test('Esc closes it', async () => {
    const w = mount(PhotoViewer, { props: { items, start: 1, guest: false }, attachTo: document.body });
    await flushPromises();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(w.emitted('close')).toHaveLength(1);
    w.unmount();
  });
});

describe('Link to forecast camera', () => {
  const props = {
    spot: { lat: 33.3, lon: -108.45 },
    properties: [{ property_id: 1, name: 'Gila', cameras: [{ camera: 'cam-a', name: 'Creek cam' }, { camera: 'cam-b', name: 'Ridge cam' }] }] as any,
    linked: new Set<string>(),
  };

  test('a labeled modal: the focus goes in, Tab stays in, Esc closes, the focus goes back', async () => {
    const from = opener();
    const w = mount(CameraLinkPicker, { props, attachTo: document.body });
    await flushPromises();
    const dlg = w.get('[data-test="camlink-picker"]').element as HTMLElement;
    expect(dlg.getAttribute('role')).toBe('dialog');
    expect(dlg.getAttribute('aria-modal')).toBe('true');
    expect(document.getElementById(dlg.getAttribute('aria-labelledby')!)?.textContent).toBe('Link to forecast camera');
    expect(dlg.contains(active())).toBe(true);
    const inside = focusables(dlg);
    inside[inside.length - 1].focus();
    press('Tab');
    expect(active()).toBe(inside[0]);
    press('Escape');
    expect(w.emitted('close')).toHaveLength(1);
    w.unmount();
    expect(active()).toBe(from);
  });

  test('no cameras yet: still a dialog the keyboard can leave with Esc', async () => {
    const w = mount(CameraLinkPicker, { props: { ...props, properties: [] }, attachTo: document.body });
    await flushPromises();
    expect(w.text()).toContain('No cameras on the server yet.');
    expect(w.get('[data-test="camlink-picker"]').element.contains(active())).toBe(true); // on Close
    press('Escape');
    expect(w.emitted('close')).toHaveLength(1);
    w.unmount();
  });
});

describe('"Which spot?" on the map', () => {
  const spot = (id: string, name: string) => ({ id, name, lat: 36.07, lon: -84.87, icon: 'camera', created: 0, updated: 0 }) as any;

  test('opened by a tap: the first row has the focus but no ring; a key brings the ring back; opened by a key: a ring at once', async () => {
    const rows = [{ id: 'w1', name: 'Creek', icon: 'camera', lat: 1, lon: 2 }, { id: 'w2', name: 'Ridge', icon: 'camera', lat: 1, lon: 2 }] as any;
    document.dispatchEvent(new Event('pointerdown'));
    const w = mount(SpotChooser, { props: { rows }, attachTo: document.body });
    await nextTick();
    await nextTick();
    const card = w.get('[data-test=spot-chooser]').element as HTMLElement;
    expect(document.activeElement).toBe(w.get('[data-test=choose-w1]').element);
    expect(card.hasAttribute('data-tapped')).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(card.hasAttribute('data-tapped')).toBe(false);
    w.unmount();
    const k = mount(SpotChooser, { props: { rows }, attachTo: document.body });
    await nextTick();
    await nextTick();
    expect(k.get('[data-test=spot-chooser]').element.hasAttribute('data-tapped')).toBe(false);
    k.unmount();
  });
  test('the focus goes to the first row and Esc cancels; Tab is not trapped (the map stays usable)', async () => {
    const from = opener();
    const w = mount(SpotChooser, { props: { rows: [spot('a', 'Creek cam'), spot('b', 'Creek feeder')] }, attachTo: document.body });
    await flushPromises();
    expect(active()?.getAttribute('data-test')).toBe('choose-a');
    const tab = press('Tab');
    expect(tab.defaultPrevented).toBe(false);
    press('Escape');
    expect(w.emitted('cancel')).toHaveLength(1);
    w.unmount();
    expect(active()).toBe(from);
  });
});

describe('useDialogFocus with `active` (an overlay shown with v-if)', () => {
  test('runs only while shown, and an overlay with nothing to focus takes the focus itself', async () => {
    const shown = ref(false);
    const closed = vi.fn();
    const Host = defineComponent({
      setup() {
        const el = ref<HTMLElement | null>(null);
        useDialogFocus(el, { trap: true, active: shown, onEscape: () => ((shown.value = false), closed()) });
        return () => h('div', [h('button', { id: 'open' }, 'Photo 1'), shown.value ? h('div', { ref: el, id: 'ov', role: 'dialog' }, 'A photo') : null]);
      },
    });
    const w = mount(Host, { attachTo: document.body });
    (document.getElementById('open') as HTMLElement).focus();
    press('Escape');
    expect(closed).not.toHaveBeenCalled(); // not shown: Esc is left alone
    shown.value = true;
    await nextTick();
    await nextTick();
    expect(active()?.id).toBe('ov');
    expect(press('Tab').defaultPrevented).toBe(true);
    expect(active()?.id).toBe('ov');
    press('Escape');
    await nextTick();
    expect(closed).toHaveBeenCalledTimes(1);
    expect(active()?.id).toBe('open');
    w.unmount();
  });
});

describe('the compass says what it shows first (voice control)', () => {
  test.each([
    [false, false],
    [false, true],
    [true, false],
  ])('turns %s, turned %s', (turns, turned) => {
    const t = compassText(turns, turned);
    expect(t.aria.startsWith(t.label + ':')).toBe(true);
  });
});
