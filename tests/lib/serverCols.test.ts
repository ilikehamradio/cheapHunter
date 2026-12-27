// Two columns on a wide screen: only the server's pages get them. The phone app's version adds nothing at all.
import { mount } from '@vue/test-utils';
import { existsSync, readFileSync } from 'node:fs';
import { h } from 'vue';
import UiCols from '../../src/components/ui/UiCols.vue';
import ServerCols from '../../src/server/shims/UiCols.vue';
import { leftCount } from '../../src/server/cols';

const slots = { default: () => [h('section', 'one'), h('section', 'two')], more: () => h('section', 'three') };
const config = readFileSync('vite.server.config.ts', 'utf8');
const css = readFileSync('src/server/shell.css', 'utf8');

test('the phone app: the sections follow each other, with nothing around them', () => {
  const w = mount({ render: () => h('main', [h(UiCols, null, slots)]) });
  expect([...w.element.children].map((e) => e.outerHTML)).toEqual(['<section>one</section>', '<section>two</section>', '<section>three</section>']);
});
test('the server’s pages: two groups, the left one first for reading and Tab', () => {
  const w = mount(ServerCols, { slots });
  expect(w.findAll('.cols > *').map((e) => [e.classes()[0], e.text()])).toEqual([['cols-a', 'onetwo'], ['cols-b', 'three']]);
  expect(mount(ServerCols, { slots: { default: slots.default } }).get('.cols-b').element.children).toHaveLength(0);
});
test('the server build swaps it, and the swapped files exist', () => {
  const shims = [...config.matchAll(/^  '([\w/]+)': '(server\/shims\/[\w.]+)',$/gm)].map((m) => [m[1], m[2]]);
  expect(shims).toContainEqual(['components/ui/UiCols', 'server/shims/UiCols.vue']);
  for (const [, to] of shims) expect(existsSync(`src/${to}`)).toBe(true);
});
test('two columns go by the room the page has, in em (bigger text gets one column), and only in the server’s styles', () => {
  expect(css).toMatch(/container:\s*page \/ inline-size/);
  expect(css).toMatch(/@container page \(min-width: 68\.75em\)/);
  expect(readFileSync('src/theme/app.css', 'utf8')).not.toContain('.cols');
});
test.each([[[], 0], [[4], 1], [[1, 1], 1], [[10, 1, 1], 1]])('sharing out groups of %j rows: %d on the left', (sizes, n) => {
  expect(leftCount(sizes)).toBe(n);
});
