import { resolveDark } from '../../src/lib/theme';

test('appearance: light / dark are fixed, system follows the phone', () => {
  expect(resolveDark('light', true)).toBe(false);
  expect(resolveDark('dark', false)).toBe(true);
  expect(resolveDark('system', true)).toBe(true);
  expect(resolveDark('system', false)).toBe(false);
});
