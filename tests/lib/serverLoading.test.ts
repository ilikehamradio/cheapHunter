// A screen of the server's pages whose files can't be fetched: the server is off, or it was updated meanwhile.
const said = vi.hoisted(() => [] as string[]);
vi.mock('../../src/composables/dialogs', () => ({ toast: async (m: string) => void said.push(m) }));
import { screenFailed, SERVER_OFF } from '../../src/server/loading';

const gone = new TypeError('Failed to fetch dynamically imported module: http://shell.test/next/assets/X-1.js');
const assign = vi.fn();
beforeEach(() => {
  said.length = 0;
  assign.mockClear();
  sessionStorage.clear();
  vi.stubGlobal('location', { assign });
});
afterEach(() => vi.unstubAllGlobals());

test('server off: said once, the open screen stays', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
  expect(await screenFailed(gone, '/patterns')).toBe('off');
  expect(said).toEqual([SERVER_OFF]);
  expect(assign).not.toHaveBeenCalled();
});
test('server updated: the address opens anew, one time only', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')));
  expect(await screenFailed(new Error('Unable to preload CSS for /next/assets/X.css'), '/patterns')).toBe('again');
  expect(assign.mock.calls[0][0]).toMatch(/\/patterns$/);
  expect(await screenFailed(gone, '/patterns')).toBe('off');
  expect(assign).toHaveBeenCalledTimes(1);
});
test('any other error is left alone', async () => expect(await screenFailed(new Error('x'), '/a')).toBe('other'));
