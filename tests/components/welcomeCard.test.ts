import { mount } from '@vue/test-utils';
import WelcomeCard from '../../src/components/WelcomeCard.vue';

test('no location yet: Use my location, then the three tips and Got it', async () => {
  const w = mount(WelcomeCard, { props: { located: false, denied: false } });
  expect(w.find('[data-test=welcome-locate]').exists()).toBe(true);
  expect(w.findAll('.tips li')).toHaveLength(3);
  expect(w.text()).toContain('Press and hold');
  await w.find('[data-test=welcome-locate]').trigger('click');
  await w.find('[data-test=welcome-done]').trigger('click');
  expect(w.emitted('locate')).toHaveLength(1);
  expect(w.emitted('done')).toHaveLength(1);
});

test('location refused: says so; already located: no location button', () => {
  expect(mount(WelcomeCard, { props: { located: false, denied: true } }).text()).toContain('Location is off');
  expect(mount(WelcomeCard, { props: { located: true, denied: false } }).find('[data-test=welcome-locate]').exists()).toBe(false);
});
