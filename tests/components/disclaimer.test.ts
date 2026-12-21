import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import DisclaimerContent from '../../src/components/DisclaimerContent.vue';
import DisclaimerGate from '../../src/components/DisclaimerGate.vue';
import { DISCLAIMER_SECTIONS, DISCLAIMER_TITLE, DISCLAIMER_VERSION } from '../../src/lib/legal';
import { setSettings, settings, settingsLoaded } from '../../src/lib/settings';

const Host = defineComponent(() => () => h(DisclaimerGate, null, { default: () => h('p', 'THE APP') }));

/** happy-dom has no layout: give every element a phone-sized viewport onto long content. */
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get: () => 2800 });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 800 });
});
afterAll(() => {
  delete (HTMLElement.prototype as any).scrollHeight;
  delete (HTMLElement.prototype as any).clientHeight;
});
function scrollTo(el: HTMLElement, top: number) {
  el.scrollTop = top;
  el.dispatchEvent(new Event('scroll'));
}

beforeEach(() => {
  settingsLoaded.value = true;
  setSettings({ acceptedDisclaimerVersion: 0 });
});

test('the disclaimer says the essentials plainly', () => {
  const all = DISCLAIMER_SECTIONS.map((s) => `${s.heading} ${s.body}`).join(' ');
  for (const phrase of ['AS IS', 'without warranty', 'out of date', 'NOT a legal survey', 'permission', 'not liable', 'at your own risk']) {
    expect(all).toContain(phrase);
  }
});

test('no owner lookups: ownership is confirmed with the county', () => {
  const all = DISCLAIMER_SECTIONS.map((s) => `${s.heading} ${s.body}`).join(' ');
  expect(all).toMatch(/confirm ownership with the county/i);
  expect(all).not.toMatch(/people-search|Fair Credit Reporting|mailing address/i);
});

test('blocks the app until accepted; accept unlocks only after scrolling to the end', async () => {
  const w = mount(Host, { attachTo: document.body });
  await flushPromises();
  expect(w.text()).toContain(DISCLAIMER_TITLE);
  expect(w.text()).not.toContain('THE APP');

  const btn = () => w.find('button.accept');
  expect(btn().text()).toContain('Scroll to the end to continue');
  expect(btn().attributes('disabled')).toBeDefined();
  await btn().trigger('click');
  expect(settings.acceptedDisclaimerVersion).toBe(0);

  const scroller = w.find('[data-testid="disclaimer-scroll"]').element as HTMLElement;
  scrollTo(scroller, 500);
  await flushPromises();
  expect(btn().attributes('disabled')).toBeDefined();

  scrollTo(scroller, 2000);
  await flushPromises();
  expect(btn().text()).toContain('I understand and agree');
  await btn().trigger('click');
  expect(settings.acceptedDisclaimerVersion).toBe(DISCLAIMER_VERSION);
  await flushPromises();
  expect(w.text()).toContain('THE APP');
  w.unmount();
});

test('once accepted, the app opens straight away', async () => {
  setSettings({ acceptedDisclaimerVersion: DISCLAIMER_VERSION });
  const w = mount(Host);
  expect(w.text()).toContain('THE APP');
  expect(w.text()).not.toContain(DISCLAIMER_TITLE);
});

test('accepting an older version asks again', () => {
  setSettings({ acceptedDisclaimerVersion: DISCLAIMER_VERSION - 1 });
  expect(mount(Host).text()).toContain(DISCLAIMER_TITLE);
});

test('shows a spinner, not the app, until settings have loaded', () => {
  settingsLoaded.value = false;
  setSettings({ acceptedDisclaimerVersion: DISCLAIMER_VERSION });
  const w = mount(Host);
  expect(w.text()).not.toContain('THE APP');
  expect(w.find('.spinner').exists()).toBe(true);
});

test('the Settings page shows every section', () => {
  const text = mount(DisclaimerContent).text();
  for (const s of DISCLAIMER_SECTIONS) expect(text).toContain(s.heading);
  expect(text).toMatch(/GNU General Public License v3/);
});
