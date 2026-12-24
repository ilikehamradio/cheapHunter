/** A picked chip is filled with the button green, which stays dark enough for white text in dark mode too (A31). */
import { mount } from '@vue/test-utils';
import { readFileSync } from 'node:fs';
import UiChip from '../../src/components/ui/UiChip.vue';

const lum = (hex: string) => {
  const c = hex.match(/[0-9a-f]{2}/gi)!.map((x) => parseInt(x, 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

test('an active chip without its own color uses --ch-brand, and white on it passes 4.5:1 in light and dark', () => {
  const w = mount(UiChip, { props: { label: 'Stand', active: true } });
  expect(w.attributes('style')).toContain('var(--ch-brand)');
  expect(w.attributes('style')).not.toContain('--ch-brand-ink');
  const css = readFileSync('src/theme/app.css', 'utf8');
  const brands = [...css.matchAll(/--ch-brand:\s*(#[0-9a-f]{6})/gi)].map((m) => m[1]);
  expect(brands.length).toBeGreaterThanOrEqual(2);
  for (const b of brands) expect(contrast(b, '#ffffff')).toBeGreaterThanOrEqual(4.5);
});
