// How to in the server's pages: the server's own how-to file, cleaned and shown here (fetch faked; made-up entries).
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, reactive } from 'vue';

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), route: { params: {} as Record<string, unknown>, query: {} as Record<string, unknown> } }));
vi.mock('vue-router', async (orig) => {
  const { reactive: r } = await import('vue');
  nav.route = r(nav.route);
  return { ...(await orig<typeof import('vue-router')>()), useRoute: () => nav.route, useRouter: () => ({ push: nav.push, replace: nav.replace }) };
});
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (p, { slots }) => () => h('div', [h('h6', p.title), slots.actions?.(), slots.default?.()]) }),
}));
const zoom = vi.hoisted(() => ({ openImageZoom: vi.fn(() => ({ close: vi.fn() })), markZoomable: vi.fn() }));
vi.mock('../../src/lib/imageZoom.js', () => zoom);

import { cleanHtml, findHowtos, HOWTO_ROUTES, normalizeHowtos } from '../../src/server/howto';
import { routes } from '../../src/server/router';
import HowToPage from '../../src/server/views/HowToPage.vue';

void reactive;
const FILE = {
  site: 'https://help.example.com/',
  sections: ['Getting started', 'Photos', 'Empty one'],
  disclaimers: { regs: { title: 'Check your state’s regulations', short: 'Seasons are your state’s to set.', html: '<p>Your state’s rules govern.</p><script>bad()</script>' } },
  howtos: [
    { slug: 'add-a-camera', title: 'Add a camera', summary: 'Name a camera and say where it is.', keywords: ['camera'], synonyms: ['new cam'], section: 'Getting started', disclaimers: ['regs', 'gone'], text: 'Open Settings then Cameras.',
      html: '<p>Open <strong>Settings</strong>.</p><p class="shot"><img src="{{IMG}}web-cameras.png" alt="The cameras list" onerror="bad()"></p><p>See <a href="#howto/share-with-a-buddy" data-howto="share-with-a-buddy">Share</a> or <a href="https://example.com/x" onclick="bad()">a site</a>.</p>' },
    { slug: 'share-with-a-buddy', title: 'Share with a buddy', summary: 'Make a share key.', section: 'Photos', text: 'Make a key.', html: '<ol start="3"><li>Tap Share.</li></ol>' },
    { slug: 'add-a-camera', title: 'A copy', html: '<p>twice</p>' },
    { slug: 'Bad Slug', title: 'Bad', html: '' },
    { slug: 'no-title', title: '   ', html: '' },
    null,
  ],
};
let answer: () => { status?: number; body?: unknown };
let fetched: string[] = [];
beforeEach(() => {
  nav.route.params = {};
  nav.route.query = {};
  for (const f of [nav.push, nav.replace, zoom.openImageZoom, zoom.markZoomable]) f.mockClear();
  answer = () => ({ body: FILE });
  fetched = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      fetched.push(new URL(url, 'http://shell.test').pathname);
      const a = answer();
      return new Response(JSON.stringify(a.body ?? {}), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());
const page = async () => {
  const w = mount(HowToPage, { attachTo: document.body });
  await flushPromises();
  return w;
};

describe('the how-to file is cleaned', () => {
  test('junk is an empty list, never a crash', () => {
    for (const j of [undefined, null, 4, 'x', [], {}, { howtos: 'no', sections: 7, disclaimers: [] }]) expect(normalizeHowtos(j)).toMatchObject({ list: [], sections: [], notes: {}, site: '' });
    expect(normalizeHowtos({ site: 'javascript:alert(1)' }).site).toBe('');
    expect(normalizeHowtos({ site: 'http://help.example.com/' }).site).toBe('');
  });
  test('bad and repeated entries are left out; sections with nothing in them too', () => {
    const d = normalizeHowtos(FILE);
    expect(d.list.map((x) => x.slug)).toEqual(['add-a-camera', 'share-with-a-buddy']);
    expect(d.sections).toEqual(['Getting started', 'Photos']);
    expect(d.list[0].notes).toEqual(['regs', 'gone']);
    expect(findHowtos(d, 'camra')[0].slug).toBe('add-a-camera');
    expect(findHowtos(d, 'zzzz')).toEqual([]);
  });
  test('only text tags, how-to and https links and the server’s own pictures get through', () => {
    const out = cleanHtml(FILE.howtos[0]!.html as string, '/next/');
    expect(out).toContain('<img src="/static/howto/web-cameras.webp" alt="The cameras list" loading="lazy">');
    expect(out).toContain('<a href="/next/howto/share-with-a-buddy" data-howto="share-with-a-buddy">Share</a>');
    expect(out).toContain('<a href="https://example.com/x" target="_blank" rel="noopener noreferrer">a site</a>');
    expect(out).not.toMatch(/onerror|onclick|bad\(\)/);
    const bad = cleanHtml(
      '<p style="x" onclick="a()">ok</p><script>alert(1)</script><style>p{}</style><iframe src="https://example.com"></iframe><img src="https://example.com/a.png"><img src="../../web/api/photos/1"><img src="{{IMG}}../x.png">' +
        '<a href="javascript:alert(1)">js</a><a href="http://example.com">plain</a><a href="/web/api/logout" data-howto="../x">in</a><form><input value="x"><button>go</button></form><div><b>kept words</b></div><ol start="9999"><li>x</li></ol><svg><script>x</script></svg>',
      '/next/',
    );
    expect(bad).toBe('<p>ok</p><span>js</span><span>plain</span><span>in</span><b>kept words</b><ol><li>x</li></ol>');
    expect(cleanHtml('', '/next/')).toBe('');
    expect(cleanHtml('<p>'.repeat(200) + 'deep', '/next/').length).toBeLessThan(2000);
  });
  test('the routes it reads, and its screens open without a sign-in like the usual How-to page', () => {
    expect(HOWTO_ROUTES).toEqual(['GET /static/{name}', 'GET /static/howto/{name}']);
    expect(routes.filter((r) => r.path.startsWith('/howto')).map((r) => [r.path, r.meta])).toEqual([['/howto', { open: true, menu: true }], ['/howto/:slug', { open: true, menu: true }]]);
  });
});

describe('the How-to screen', () => {
  test('lists every how-to by section from the server’s own file, and search finds one with a typo', async () => {
    const w = await page();
    expect(fetched).toEqual(['/static/howto.json']);
    expect(w.findAll('[data-test="howto-row"]').map((r) => r.text())).toEqual(['Add a camera', 'Share with a buddy']);
    expect(w.text()).toContain('check your state’s regulations');
    expect(w.get('[data-test="howto-site"]').attributes()).toMatchObject({ href: 'https://help.example.com/', target: '_blank', rel: 'noopener noreferrer' });
    await w.get('[data-test="howto-q"]').setValue('shair buddy');
    expect(w.get('[data-test="howto-count"]').text()).toBe('1 how-to');
    await w.get('[data-test="howto-result"]').trigger('click');
    expect(nav.push).toHaveBeenCalledWith('/howto/share-with-a-buddy');
    await w.get('[data-test="howto-q"]').setValue('qqqqqq');
    expect(w.get('[data-test="howto-count"]').text()).toContain('Nothing found');
    w.unmount();
  });
  test('one how-to: its steps, picture and notes; a how-to link opens here, a picture opens to zoom', async () => {
    nav.route.params = { slug: 'add-a-camera' };
    const w = await page();
    const a = w.get('[data-test="howto-article"]');
    expect(a.get('h1').text()).toBe('Add a camera');
    expect(a.find('script').exists()).toBe(false);
    expect(a.get('[data-test="howto-notes"]').text()).toContain('Check your state’s regulations: Seasons are your state’s to set.');
    expect(a.get('[data-test="howto-notes"]').text()).not.toContain('bad()');
    await a.get('a[data-howto]').trigger('click');
    expect(nav.push).toHaveBeenCalledWith('/howto/share-with-a-buddy');
    await a.get('img').trigger('click');
    expect(zoom.openImageZoom).toHaveBeenCalledWith('http://localhost:3000/static/howto/web-cameras.webp', 'The cameras list', expect.anything());
    await a.get('[data-test="howto-all"]').trigger('click');
    expect(nav.push).toHaveBeenCalledWith('/howto');
    w.unmount();
  });
  test.each(['gone', '../x', '<b>'])('a how-to this server doesn’t have (%j) says so, with a way back', async (slug) => {
    nav.route.params = { slug };
    const w = await page();
    expect(w.get('[data-test="howto-missing"]').text()).toContain('isn’t in this version');
    expect(w.find('[data-test="howto-all"]').exists()).toBe(true);
    w.unmount();
  });
  test('a file that can’t be read says so and can be tried again', async () => {
    answer = () => ({ status: 500, body: { detail: 'down' } });
    const w = await page();
    expect(w.get('[data-test="howto-error"]').text()).toContain('couldn’t be read');
    answer = () => ({ body: FILE });
    await w.get('[data-test="howto-retry"]').trigger('click');
    await flushPromises();
    expect(w.findAll('[data-test="howto-row"]')).toHaveLength(2);
    answer = () => ({ body: { howtos: [] } });
    w.unmount();
    const e = await page();
    expect(e.get('[data-test="howto-error"]').text()).toContain('no how-tos');
    e.unmount();
  });
});
