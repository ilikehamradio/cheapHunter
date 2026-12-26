import { mount } from '@vue/test-utils';
import { readFileSync } from 'node:fs';
import WelcomeCard from '../../src/components/WelcomeCard.vue';

test('no location yet: the three tips, then Use my location beside Got it', async () => {
  const w = mount(WelcomeCard, { props: { located: false, denied: false } });
  expect(w.find('[data-test=welcome-locate]').exists()).toBe(true);
  expect(w.findAll('.tips li')).toHaveLength(3);
  expect(w.text()).toContain('Press and hold');
  expect(w.text()).toContain('Tap any land');
  expect(w.text()).toContain('More → How to…');
  await w.find('[data-test=welcome-locate]').trigger('click');
  await w.find('[data-test=welcome-done]').trigger('click');
  expect(w.emitted('locate')).toHaveLength(1);
  expect(w.emitted('done')).toHaveLength(1);
});

test('location refused: says so; already located: no location button and no note', () => {
  const denied = mount(WelcomeCard, { props: { located: false, denied: true } });
  expect(denied.get('[data-test=welcome-denied]').text()).toContain('Location is off');
  expect(denied.find('[data-test=welcome-locate]').exists()).toBe(true);
  const located = mount(WelcomeCard, { props: { located: true, denied: false } });
  expect(located.find('[data-test=welcome-locate]').exists()).toBe(false);
  expect(located.find('[data-test=welcome-denied]').exists()).toBe(false);
  // refused earlier but located since: nothing about it being off
  expect(mount(WelcomeCard, { props: { located: true, denied: true } }).find('[data-test=welcome-denied]').exists()).toBe(false);
  // not asked yet: no note, just the button
  expect(mount(WelcomeCard, { props: { located: false, denied: false } }).find('[data-test=welcome-denied]').exists()).toBe(false);
});

test('M8: the tips come before the buttons and the two buttons share one row, so no tip is behind Got it on a small phone', () => {
  const w = mount(WelcomeCard, { props: { located: false, denied: true } });
  const kids = [...w.element.children].map((e) => e.className.split(' ').find((c: string) => ['title', 'tips', 'where', 'done'].includes(c)));
  expect(kids).toEqual(['title', 'tips', 'where', 'done']);
  const row = w.get('.done');
  expect(row.findAll('button').map((b) => b.text())).toEqual(['Use my location', 'Got it']);
  // one row (the layout itself is measured in the browser walk: the card's scrollHeight equals its height at 320 to 800 px)
  const css = readFileSync('src/components/WelcomeCard.vue', 'utf8');
  expect(css).toMatch(/\.done \{\s*display: flex;\s*gap: 10px;/);
});
