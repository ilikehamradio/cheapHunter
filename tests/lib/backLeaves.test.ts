/** Android back with nothing left to go back to, or on a screen a share opened: the app before this one shows again. */
const phone = vi.hoisted(() => ({ platform: 'android', minimized: 0 }));
vi.mock('@capacitor/core', async (orig) => {
  const real: any = await orig();
  return { ...real, Capacitor: { ...real.Capacitor, getPlatform: () => phone.platform } };
});
vi.mock('@capacitor/app', () => ({ App: { minimizeApp: async () => void phone.minimized++, addListener: async () => ({ remove: async () => {} }) } }));

import { mount } from '@vue/test-utils';
import { createRouter, createWebHistory } from 'vue-router';
import { useBackLeaves } from '../../src/composables/backLeaves';
import { openIncoming, shareReturn, type ShareNav } from '../../src/lib/incomingLocation';

const page = { template: '<i />' };
let done: (() => void) | null = null;
async function app() {
  window.history.replaceState(null, '', '/');
  const router = createRouter({ history: createWebHistory(), routes: [{ path: '/:p(.*)*', component: page }] });
  const w = mount({ template: '<i />', setup: () => useBackLeaves() }, { global: { plugins: [router] } });
  await router.isReady();
  done = () => w.unmount();
  const nav: ShareNav = {
    path: () => router.currentRoute.value.path,
    push: (p) => router.push(p),
    replace: (p) => router.replace(p),
    toMap: () => router.replace('/'),
  };
  return { router, nav };
}
/** Back as Ionic sends it: the highest priority first. True: it was left to the router. */
function back(): boolean {
  let handler: ((next: () => void) => void) | null = null;
  let passed = false;
  document.dispatchEvent(new CustomEvent('ionBackButton', { detail: { register: (_p: number, h: any) => (handler = h) } }));
  if (!handler) return true;
  (handler as (next: () => void) => void)(() => (passed = true));
  return passed;
}
beforeEach(() => {
  Object.assign(phone, { platform: 'android', minimized: 0 });
  shareReturn.path = null;
});
afterEach(() => {
  done?.();
  done = null;
});
const photos = { kind: 'photos' as const, id: null, count: 0, refused: 1, tooMany: 0, max: 0 };

test('on the first screen Back leaves the app; on a screen opened from it, the router goes back', async () => {
  const { router } = await app();
  expect(back()).toBe(false);
  expect(phone.minimized).toBe(1);
  await router.push('/spots');
  expect(back()).toBe(true);
  expect(phone.minimized).toBe(1);
});

test('photos shared from another app: Back on Upload photos returns to that app, once', async () => {
  const { nav } = await app();
  await openIncoming(photos, nav);
  expect(nav.path()).toBe('/forecast/upload');
  expect(back()).toBe(false);
  expect(phone.minimized).toBe(1);
  expect(nav.path()).toBe('/forecast/upload'); // the list is still there
  expect(back()).toBe(true); // opened again later: the usual back
});

test('moved on to another screen after a share: the usual back there, and on return', async () => {
  const { router, nav } = await app();
  await openIncoming(photos, nav);
  await router.push('/forecast');
  expect(back()).toBe(true);
  await router.push('/forecast/upload');
  expect(back()).toBe(true);
  expect(phone.minimized).toBe(0);
});

test('not Android: Back is left alone', async () => {
  phone.platform = 'web';
  await app();
  expect(back()).toBe(true);
  expect(phone.minimized).toBe(0);
});
