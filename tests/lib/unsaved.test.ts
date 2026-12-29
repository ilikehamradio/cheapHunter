// A form with something unsaved in it is never lost without asking: moving to another screen, another form in its
// place, closing the browser tab.
import { mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';

const confirmDialog = vi.fn();
vi.mock('../../src/composables/dialogs', () => ({ confirmDialog: (...a: unknown[]) => confirmDialog(...a) }));
import { guardUnsaved, useUnsaved } from '../../src/composables/unsaved';

const view = defineComponent({ render: () => h('div') });
const setup = async () => {
  const router = createRouter({ history: createMemoryHistory(), routes: ['/a', '/b', '/signin', '/setup'].map((path) => ({ path, component: view })) });
  guardUnsaved(router);
  await router.push('/a');
  return router;
};
let dirty = false;
let drop = vi.fn();
let mayDrop: () => Promise<boolean>;
const form = () => mount(defineComponent({ setup: () => ((mayDrop = useUnsaved(() => dirty, drop)), () => h('div')) }));
let w: ReturnType<typeof form>;

beforeEach(() => {
  dirty = false;
  drop = vi.fn(() => (dirty = false));
  confirmDialog.mockReset();
  w = form();
});
afterEach(() => w.unmount());

test('nothing changed: leaves without a question', async () => {
  const r = await setup();
  await r.push('/b');
  expect(r.currentRoute.value.path).toBe('/b');
  expect(confirmDialog).not.toHaveBeenCalled();
});
test('something changed: Keep editing stays and keeps it; leaving puts the form back, and is asked once', async () => {
  const r = await setup();
  dirty = true;
  confirmDialog.mockResolvedValueOnce(false);
  await r.push('/b');
  expect(r.currentRoute.value.path).toBe('/a');
  expect(drop).not.toHaveBeenCalled();
  confirmDialog.mockResolvedValueOnce(true);
  await r.push('/b');
  expect(r.currentRoute.value.path).toBe('/b');
  expect(drop).toHaveBeenCalledTimes(1);
  await r.push('/a');
  expect(confirmDialog).toHaveBeenCalledTimes(2);
});
test.each(['/signin', '/setup', '/a?x=1'])('%s is never held up', async (to) => {
  const r = await setup();
  dirty = true;
  await r.push(to);
  expect(r.currentRoute.value.fullPath).toBe(to);
  expect(confirmDialog).not.toHaveBeenCalled();
});
test('a screen that is gone asks nothing', async () => {
  const r = await setup();
  dirty = true;
  w.unmount();
  await r.push('/b');
  expect(r.currentRoute.value.path).toBe('/b');
});
test('the same question inside a screen', async () => {
  expect(await mayDrop()).toBe(true);
  dirty = true;
  confirmDialog.mockResolvedValueOnce(false);
  expect(await mayDrop()).toBe(false);
  expect(dirty).toBe(true);
  confirmDialog.mockResolvedValueOnce(true);
  expect(await mayDrop()).toBe(true);
  expect(dirty).toBe(false);
});
test('closing the tab: the browser asks only while something is unsaved', async () => {
  await setup();
  const close = () => {
    const e = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(e);
    return e.defaultPrevented;
  };
  expect(close()).toBe(false);
  dirty = true;
  expect(close()).toBe(true);
});
