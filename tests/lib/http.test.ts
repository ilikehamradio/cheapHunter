// JSON GET/POST: plain fetch in a browser, CapacitorHttp on a phone.
const native = vi.hoisted(() => ({ on: false, request: vi.fn() }));
vi.mock('@capacitor/core', async (orig) => {
  const real: any = await orig();
  return {
    ...real,
    Capacitor: { ...real.Capacitor, isNativePlatform: () => native.on },
    CapacitorHttp: { request: native.request },
  };
});

import { assertSafeToSend, deleteJson, NotJson, getJson, HttpError, InsecureRefused, patchJson, postJson, setInsecureOriginCheck } from '../../src/lib/platform/http';

const reply = (status: number, body?: unknown) => ({
  ok: status < 400,
  status,
  json: async () => {
    if (body === undefined) throw new SyntaxError('no body');
    return body;
  },
});

beforeEach(() => {
  native.on = false;
  native.request.mockReset();
  (globalThis as any).fetch = vi.fn(async () => reply(200, { ok: true }));
});

describe('browser (fetch)', () => {
  test('GET sends the headers, no body, no content type', async () => {
    expect(await getJson('https://api.example.com/x', { headers: { A: '1' } })).toEqual({ ok: true });
    const [url, init] = (fetch as any).mock.calls[0];
    expect(url).toBe('https://api.example.com/x');
    expect(init).toMatchObject({ method: 'GET', headers: { A: '1' } });
    expect(init.body).toBeUndefined();
  });

  test('POST sends JSON with a content type', async () => {
    await postJson('https://api.example.com/x', { a: 1 }, { headers: { A: '1' } });
    const [, init] = (fetch as any).mock.calls[0];
    expect(init).toMatchObject({ method: 'POST', body: '{"a":1}', headers: { A: '1', 'Content-Type': 'application/json' } });
  });

  test('PATCH sends JSON; DELETE sends no body and a 204 is null', async () => {
    await patchJson('https://api.example.com/x', { a: 1 });
    expect((fetch as any).mock.calls[0][1]).toMatchObject({ method: 'PATCH', body: '{"a":1}', headers: { 'Content-Type': 'application/json' } });
    (globalThis as any).fetch = vi.fn(async () => reply(204));
    expect(await deleteJson('https://api.example.com/x', { headers: { A: '1' } })).toBeNull();
    const [, init] = (fetch as any).mock.calls[0];
    expect(init).toMatchObject({ method: 'DELETE', headers: { A: '1' } });
    expect(init.body).toBeUndefined();
  });

  test('204 No Content → null', async () => {
    (globalThis as any).fetch = vi.fn(async () => reply(204));
    expect(await postJson('https://api.example.com/x', {})).toBeNull();
  });

  test("errors carry the status and the server's detail", async () => {
    (globalThis as any).fetch = vi.fn(async () => reply(403, { detail: 'not allowed' }));
    const e = await getJson('https://api.example.com/x').catch((x) => x);
    expect(e).toBeInstanceOf(HttpError);
    expect(e).toMatchObject({ status: 403, detail: 'not allowed', message: 'HTTP 403' });
    (globalThis as any).fetch = vi.fn(async () => reply(500));
    expect(await getJson('https://api.example.com/x').catch((x) => x)).toMatchObject({ status: 500, detail: undefined });
  });

  test("errors keep the whole JSON body (the forecast server's setup_required flag)", async () => {
    (globalThis as any).fetch = vi.fn(async () => reply(503, { detail: 'not set up', setup_required: true, setup_url: '/setup' }));
    expect(await getJson('https://api.example.com/x').catch((x) => x)).toMatchObject({ status: 503, detail: 'not set up', body: { setup_required: true } });
    (globalThis as any).fetch = vi.fn(async () => reply(500, [1, 2]));
    expect((await getJson('https://api.example.com/x').catch((x) => x)).body).toBeUndefined();
  });

  test("a web page instead of JSON (Wi-Fi sign-in, proxy error page) is said in plain words", async () => {
    (globalThis as any).fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => JSON.parse('<html>sign in</html>') }));
    const e = await getJson('https://api.example.com/x').catch((x) => x);
    expect(e).toBeInstanceOf(NotJson);
    expect(e.message).not.toMatch(/Unexpected token/);
    expect(e.message).toMatch(/web page came back/);
  });

  test('a canceled request says so', async () => {
    const ctrl = new AbortController();
    (globalThis as any).fetch = vi.fn(async () => {
      ctrl.abort();
      throw new Error('aborted');
    });
    await expect(getJson('https://api.example.com/x', { signal: ctrl.signal })).rejects.toThrow('Canceled');
  });
});

describe('phone (CapacitorHttp)', () => {
  beforeEach(() => (native.on = true));

  test('GET and POST go through the native stack', async () => {
    native.request.mockResolvedValue({ status: 200, data: { a: 1 } });
    expect(await getJson('https://api.example.com/x', { headers: { A: '1' } })).toEqual({ a: 1 });
    expect(native.request.mock.calls[0][0]).toMatchObject({ method: 'GET', url: 'https://api.example.com/x', headers: { A: '1' }, data: undefined });
    await postJson('https://api.example.com/y', { b: 2 });
    expect(native.request.mock.calls[1][0]).toMatchObject({ method: 'POST', data: { b: 2 }, headers: { 'Content-Type': 'application/json' } });
    expect(fetch).not.toHaveBeenCalled();
  });

  test('PATCH and DELETE go through the native stack too', async () => {
    native.request.mockResolvedValue({ status: 204, data: '' });
    expect(await deleteJson('https://api.example.com/x')).toBeNull();
    expect(native.request.mock.calls[0][0]).toMatchObject({ method: 'DELETE', data: undefined });
    native.request.mockResolvedValue({ status: 200, data: { a: 1 } });
    expect(await patchJson('https://api.example.com/x', { b: 2 })).toEqual({ a: 1 });
    expect(native.request.mock.calls[1][0]).toMatchObject({ method: 'PATCH', data: { b: 2 } });
  });

  test('string bodies are parsed; empty bodies are null', async () => {
    native.request.mockResolvedValue({ status: 200, data: '{"a":2}' });
    expect(await getJson('https://api.example.com/x')).toEqual({ a: 2 });
    native.request.mockResolvedValue({ status: 204, data: '' });
    expect(await postJson('https://api.example.com/x', {})).toBeNull();
  });

  test('a web page instead of JSON is said in plain words on a phone too', async () => {
    native.request.mockResolvedValue({ status: 200, data: '<html>captive portal</html>' });
    await expect(getJson('https://api.example.com/x')).rejects.toBeInstanceOf(NotJson);
  });

  test('errors carry the detail, from an object or a JSON string', async () => {
    native.request.mockResolvedValue({ status: 401, data: { detail: 'missing or wrong API token' } });
    expect(await getJson('https://api.example.com/x').catch((x) => x)).toMatchObject({ status: 401, detail: 'missing or wrong API token' });
    native.request.mockResolvedValue({ status: 404, data: '{"detail":"no such thing"}' });
    expect(await getJson('https://api.example.com/x').catch((x) => x)).toMatchObject({ status: 404, detail: 'no such thing' });
    native.request.mockResolvedValue({ status: 502, data: '<html>bad gateway</html>' });
    expect(await getJson('https://api.example.com/x').catch((x) => x)).toMatchObject({ status: 502, detail: undefined });
    native.request.mockResolvedValue({ status: 503, data: '{"detail":"not set up","setup_required":true}' });
    expect(await getJson('https://api.example.com/x').catch((x) => x)).toMatchObject({ status: 503, body: { setup_required: true } });
  });
});

describe('keys over plain http only with an agreement for that exact origin', () => {
  const keyHeaders: Record<string, string>[] = [{ Authorization: 'Bearer test-token' }, { 'x-api-token': 'test-token' }, { COOKIE: 'a=b' }];
  let agreed: string[];
  beforeEach(() => {
    agreed = [];
    setInsecureOriginCheck(async (o) => agreed.includes(o));
  });
  afterAll(() => setInsecureOriginCheck(() => false));

  test.each(['http://192.168.50.20:8080/api/v1/whoami', 'http://localhost:8080/x', 'http://forecast.example.com/x'])(
    'no agreement: no key to %s, on the browser or the phone',
    async (url) => {
      for (const headers of keyHeaders) {
        native.on = false;
        await expect(getJson(url, { headers })).rejects.toBeInstanceOf(InsecureRefused);
        await expect(postJson(url, {}, { headers })).rejects.toBeInstanceOf(InsecureRefused);
        native.on = true;
        await expect(getJson(url, { headers })).rejects.toBeInstanceOf(InsecureRefused);
      }
      expect(fetch).not.toHaveBeenCalled();
      expect(native.request).not.toHaveBeenCalled();
    },
  );

  test('an agreement covers exactly its scheme, host and port', async () => {
    agreed = ['http://192.168.50.20:8080'];
    const auth = { headers: { Authorization: 'Bearer test-token' } };
    await getJson('http://192.168.50.20:8080/api/v1/whoami', auth);
    expect(fetch).toHaveBeenCalledTimes(1);
    for (const other of ['http://192.168.50.20:8081/x', 'http://192.168.50.21:8080/x', 'http://192.168.50.20/x'])
      await expect(getJson(other, auth)).rejects.toBeInstanceOf(InsecureRefused);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  test.each(['http://0xC0A83201/x', 'http://192.168.50.1@evil.example.com/x', '/forecast-dev/x', 'ftp://192.168.50.20/x', 'https://user@forecast.example.com/x'])(
    'disguised or odd addresses never get a key, agreement or not: %s',
    async (url) => {
      agreed = ['http://192.168.50.1', 'http://evil.example.com', 'http://0xc0a83201'];
      await expect(getJson(url, { headers: { Authorization: 'Bearer test-token' } })).rejects.toBeInstanceOf(InsecureRefused);
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  test('https needs no agreement; requests without a key are unaffected', async () => {
    await getJson('https://forecast.example.com/x', { headers: { Authorization: 'Bearer test-token' } });
    await getJson('http://example.com/public.json');
    expect(fetch).toHaveBeenCalledTimes(2);
    await expect(assertSafeToSend('http://example.com/x', { Accept: 'application/json' })).resolves.toBeUndefined();
  });
});
