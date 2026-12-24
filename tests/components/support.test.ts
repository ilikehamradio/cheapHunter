// The optional tip jar: one "Support the project" row on the More page that opens the tip page in the system browser
// (through openExternal, like every other outside link). No in-app payment, no widget, nothing loaded from Ko-fi.
import { flushPromises, mount } from '@vue/test-utils';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { defineComponent, h, onMounted } from 'vue';

const opened = vi.hoisted(() => [] as string[]);
vi.mock('../../src/lib/platform/share', async (orig) => ({
  ...(await orig<typeof import('../../src/lib/platform/share')>()),
  openExternal: vi.fn(async (url: string) => {
    opened.push(url);
    return true;
  }),
}));
vi.mock('@ionic/vue', () => ({
  useIonRouter: () => ({ push: vi.fn(), navigate: vi.fn(), back: vi.fn(), canGoBack: () => false }),
  onIonViewWillEnter: (f: () => void) => onMounted(f),
  onIonViewDidLeave: () => {},
  alertController: { create: vi.fn() },
  toastController: { create: vi.fn() },
  actionSheetController: { create: vi.fn() },
}));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));

import { TIP_URL } from '../../src/lib/support';
import MorePage from '../../src/views/MorePage.vue';

beforeEach(() => (opened.length = 0));

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|vue|html)$/.test(p) ? [p] : [];
  });
}

describe('Support the project', () => {
  test('the tip page is the plain Ko-fi page, with no tracking parameters', () => {
    expect(TIP_URL).toBe('https://ko-fi.com/cheaphunter');
  });

  test('the More page has the row, and it opens the tip page in the system browser', async () => {
    const w = mount(MorePage);
    await flushPromises();
    const row = w.get('[data-testid="row-support"]');
    expect(row.text()).toContain('Support the project');
    await row.trigger('click');
    expect(opened).toEqual([TIP_URL]);
  });

  test('says tips are optional and buy nothing, and never calls them donations', async () => {
    const w = mount(MorePage);
    await flushPromises();
    const text = w.get('[data-testid="support-text"]').text();
    expect(text).toContain("It's free and always will be");
    expect(text).toContain("Tips are optional, aren't tax-deductible, and don't buy support or features");
    expect(text).toContain('under the GPL');
    expect(w.text().toLowerCase()).not.toMatch(/donat|charit/);
  });

  test('nothing in the app loads Ko-fi (no script, iframe, widget or image), and the URL lives in one place', () => {
    const root = join(__dirname, '../..');
    const all = [...files(join(root, 'src')), join(root, 'index.html')];
    const using = all.filter((f) => /https?:\/\/(www\.)?ko-fi\.com/i.test(readFileSync(f, 'utf8')));
    expect(using.map((f) => f.slice(root.length + 1))).toEqual(['src/lib/support.ts']);
    for (const f of all) {
      const t = readFileSync(f, 'utf8').toLowerCase();
      expect(t).not.toMatch(/<(script|iframe|img|link)[^>]*ko-?fi/);
      expect(t).not.toContain('kofiwidget');
    }
  });
});
