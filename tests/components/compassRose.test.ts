import { mount } from '@vue/test-utils';
import CompassRose from '../../src/components/CompassRose.vue';

test('on the map: a labeled switch, one button, the label inside it (so the label is tappable too)', async () => {
  const w = mount(CompassRose, { props: { bearing: 30, size: 46, label: 'North up', aria: 'Map is north up. Tap to have it turn with you.' } });
  expect(w.findAll('button')).toHaveLength(1);
  expect(w.find('button').attributes('aria-label')).toBe('Map is north up. Tap to have it turn with you.');
  expect(w.find('.compass-label').text()).toBe('North up');
  expect(w.find('.compass').attributes('style')).toContain('width: 46px');
  expect(w.find('svg').attributes('style')).toContain('rotate(-30deg)');
  await w.find('.compass-label').trigger('click');
  expect(w.emitted('press')).toHaveLength(1);
});

test('in the navigation banner: the plain round compass, no label', () => {
  const w = mount(CompassRose, { props: { bearing: 0, size: 52 } });
  expect(w.find('.compass-label').exists()).toBe(false);
  expect(w.find('button').attributes('aria-label')).toBe('Compass: tap for north up');
  expect(w.find('button').attributes('style')).toContain('width: 52px');
});
