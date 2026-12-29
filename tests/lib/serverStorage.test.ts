// Photos & storage: wording, numbers, the live watcher (stream, reconnect, polling fallback, stop) and the HTTP
// calls against a fake server. The server, keys, cards and numbers are all made up.
import { Preferences } from '@capacitor/preferences';
import { forecastServer, manualPairing, pair, resetLaunchStateForTests } from '../../src/lib/forecastServer';
import { HttpError } from '../../src/lib/platform/http';
import {
  autoImportText, cancelImport, emptyState, filesText, fmtBytes, fmtEta, getImports, getStorage, ImportWatcher, normalizeImport, normalizeImports,
  normalizeStorage, OFFLINE_MESSAGE, openImportStream, percent, POLL_MS, recentFilesText, speedText, STALE_MS, stateText, UNSUPPORTED_MESSAGE, usedShare, type Import,
  type ImportList, type WatchDeps,
} from '../../src/lib/serverStorage';

const base: Import = {
  id: 'imp-1', source: 'sd', card_label: 'CAM1', camera: 'Water hole', state: 'copying', files_total: 300, files_done: 120, files_skipped: 6, files_failed: 0,
  bytes_total: 4_000_000_000, bytes_done: 1_000_000_000, rate_bps: 25_000_000, eta_s: 125, started_at: '2026-11-20T10:00:00Z', finished_at: null,
  error: null, safe_to_remove: false,
};
const mk = (o: Partial<Import> = {}): Import => ({ ...base, ...o });
const ev = (i: Partial<Import>) => `event: import\ndata: ${JSON.stringify(mk(i))}\n\n`;
const STORAGE = {
  hardware: { model: 'Raspberry Pi 5 Model B', is_pi: true },
  drive: { present: true, label: 'TRAILCAMS', fs: 'exfat', total_bytes: 1_000_000_000_000, free_bytes: 600_000_000_000, low_space: false },
  sftp: { enabled: true, port: 2222, user: 'photos', fingerprint: 'SHA256:made-up-fingerprint-for-tests', password: 'never-shown' },
  auto_import: { enabled: true, supported: true, reason: null },
};

describe('plain words', () => {
  test('each state, for an SD card and the SFTP inbox', () => {
    expect(stateText(mk({ state: 'detected' }))).toBe('Found card CAM1. Getting ready…');
    expect(stateText(mk())).toBe('Copying photos from card CAM1…');
    expect(stateText(mk({ card_label: null }))).toBe('Copying photos from the card…');
    expect(stateText(mk({ state: 'verifying' }))).toBe('Checking copies…');
    expect(stateText(mk({ state: 'done', safe_to_remove: true }))).toBe('Done — safe to remove the card');
    expect(stateText(mk({ state: 'done', safe_to_remove: false }))).toBe("Done. Don't remove the card yet");
    expect(stateText(mk({ state: 'failed', error: 'The drive is full' }))).toBe('Failed: The drive is full');
    expect(stateText(mk({ state: 'failed' }))).toBe('Failed: something went wrong');
    expect(stateText(mk({ state: 'cancelled', safe_to_remove: true }))).toBe('Stopped — safe to remove the card');
    expect(stateText(mk({ source: 'sftp', state: 'copying' }))).toBe('Moving photos from the SFTP inbox…');
    expect(stateText(mk({ source: 'sftp', state: 'done', safe_to_remove: true }))).toBe('Done');
  });

  test('progress, files, speed and time left', () => {
    expect(percent(mk())).toBe('25%');
    expect(percent(mk({ bytes_total: null }))).toBe('42%'); // (120 + 6) of 300 files
    expect(percent(mk({ bytes_total: null, files_total: null }))).toBeNull();
    expect(percent(mk({ state: 'done' }))).toBe('100%');
    expect(filesText(mk())).toBe('Files: 120 of 300 · 6 already on the drive');
    expect(filesText(mk({ files_total: null, files_skipped: 0 }))).toBe('Files: 120');
    // the Recent copies line: "files" right after the count, never after the skipped part
    // (it read "0 of 40 · 40 already on the drive files")
    expect(recentFilesText(mk({ state: 'done', files_done: 0, files_total: 40, files_skipped: 40 }))).toBe('0 of 40 files · 40 already on the drive');
    expect(recentFilesText(mk({ state: 'done', files_done: 1, files_total: 1, files_skipped: 0 }))).toBe('1 of 1 file');
    expect(recentFilesText(mk({ files_total: null, files_skipped: 0 }))).toBe('120 files');
    expect(speedText(mk())).toBe('25.0 MB/s · about 2 min left');
    expect(speedText(mk({ state: 'done' }))).toBeNull();
    expect(fmtEta(30)).toBe('less than a minute left');
    expect(fmtEta(7500)).toBe('about 2 h 5 min left');
    expect(fmtBytes(512)).toBe('512 bytes');
    expect(fmtBytes(1_500_000_000)).toBe('1.5 GB');
    expect(fmtBytes(null)).toBe('?');
  });

  test('SD import: on, off, or not available with the reason', () => {
    expect(autoImportText({ enabled: true, supported: true, reason: null }).value).toBe('On');
    expect(autoImportText({ enabled: false, supported: true, reason: null }).sub).toMatch(/on the server's web page/);
    expect(autoImportText({ enabled: true, supported: false, reason: 'Running in Docker without USB access' })).toEqual({
      value: 'Not available',
      sub: 'Running in Docker without USB access',
    });
  });

  test('drive share used', () => {
    expect(usedShare(normalizeStorage(STORAGE).drive)).toBeCloseTo(0.4);
    expect(usedShare(normalizeStorage({}).drive)).toBeNull();
  });
});

describe('normalizing what the server sends', () => {
  test('storage keeps only the known fields: never a password', () => {
    const s = normalizeStorage(STORAGE);
    expect(JSON.stringify(s)).not.toContain('never-shown');
    expect(s.sftp).toEqual({ enabled: true, port: 2222, user: 'photos', fingerprint: 'SHA256:made-up-fingerprint-for-tests' });
    expect(normalizeStorage(null).drive.present).toBe(false);
  });

  test('bad imports are dropped; a finished "active" one is not active', () => {
    expect(normalizeImport({ id: 'x', state: 'exploded' })).toBeNull();
    expect(normalizeImport({ state: 'copying' })).toBeNull();
    expect(normalizeImport({ id: 'x', state: 'copying', files_done: -3, thumbnail: 'data:image/jpeg;base64,AAAA' })).toMatchObject({ files_done: 0 });
    expect(JSON.stringify(normalizeImport({ id: 'x', state: 'copying', thumbnail: 'data:...' }))).not.toContain('thumbnail');
    expect(normalizeImports({ active: mk({ state: 'done' }), recent: [mk({ id: 'a', state: 'done' }), { junk: 1 }] })).toMatchObject({ active: null, recent: [{ id: 'a' }] });
  });
});

// ---------------------------------------------------------------- the watcher, with a fake stream and fake timers

/** A controllable event stream: each open() is one connection. */
function fakeStream() {
  const conns: { signal: AbortSignal; open: () => void; push: (t: string) => void; end: () => void; fail: (e: unknown) => void }[] = [];
  const openStream: WatchDeps['openStream'] = (signal, onOpen, onChunk) =>
    new Promise<void>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('Canceled')));
      conns.push({ signal, open: onOpen, push: onChunk, end: resolve, fail: reject });
    });
  return { conns, openStream, last: () => conns[conns.length - 1] };
}

function setup(over: Partial<WatchDeps> = {}, list: ImportList = { active: null, recent: [] }) {
  const s = fakeStream();
  const deps = {
    getImports: vi.fn(async () => list),
    getStorage: vi.fn(async () => normalizeStorage(STORAGE)),
    openStream: s.openStream,
    ...over,
  } as Record<keyof WatchDeps, any>;
  const w = new ImportWatcher({ deps, withStorage: true });
  return { w, s, deps };
}

describe('ImportWatcher', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  test('loads once, then follows the stream: progress, a ping, and a finish', async () => {
    const { w, s, deps } = setup();
    await w.start();
    expect(w.state.storage?.drive.label).toBe('TRAILCAMS');
    s.last().open();
    expect(w.state.phase).toBe('live');
    s.last().push(ev({ files_done: 10 }).slice(0, 25));
    expect(w.state.active).toBeNull(); // half an event: nothing yet
    s.last().push(ev({ files_done: 10 }).slice(25) + 'event: ping\ndata: {}\n\n' + ev({ files_done: 20 }));
    expect(w.state.active?.files_done).toBe(20);
    s.last().push(ev({ state: 'done', safe_to_remove: true }));
    expect(w.state.active).toBeNull();
    expect(w.state.recent[0]).toMatchObject({ id: 'imp-1', state: 'done' });
    await vi.advanceTimersByTimeAsync(0);
    expect(deps.getStorage).toHaveBeenCalledTimes(2); // free space refreshed after the copy
    expect(deps.getImports).toHaveBeenCalledTimes(1); // no polling while live
    await vi.advanceTimersByTimeAsync(10 * POLL_MS);
    expect(deps.getImports).toHaveBeenCalledTimes(1);
    w.stop();
  });

  test('stream drops: polls every 3 s, reconnects with backoff, stops polling once back', async () => {
    const { w, s, deps } = setup();
    await w.start();
    s.last().open();
    s.last().fail(new TypeError('network error'));
    await vi.advanceTimersByTimeAsync(0);
    expect(w.state.phase).toBe('polling');
    expect(deps.getImports).toHaveBeenCalledTimes(2); // one at once
    await vi.advanceTimersByTimeAsync(1000); // first retry after 1 s
    expect(s.conns.length).toBe(2);
    s.last().fail(new TypeError('network error'));
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(1999);
    expect(s.conns.length).toBe(2); // next retry after 2 s
    await vi.advanceTimersByTimeAsync(1);
    expect(s.conns.length).toBe(3);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    const polls = deps.getImports.mock.calls.length;
    expect(polls).toBeGreaterThanOrEqual(3);
    s.last().open();
    expect(w.state.phase).toBe('live');
    await vi.advanceTimersByTimeAsync(0);
    const afterOpen = deps.getImports.mock.calls.length; // one catch-up load
    await vi.advanceTimersByTimeAsync(5 * POLL_MS);
    expect(deps.getImports.mock.calls.length).toBe(afterOpen);
    w.stop();
  });

  test('no stream on the server (404): polling only, no retries', async () => {
    const { w, s, deps } = setup();
    await w.start();
    s.last().fail(new HttpError(404));
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(s.conns.length).toBe(1);
    expect(w.state.phase).toBe('polling');
    expect(deps.getImports.mock.calls.length).toBeGreaterThanOrEqual(10);
    w.stop();
  });

  test('a quiet stream (no ping for 45 s) is closed and reopened', async () => {
    const { w, s } = setup();
    await w.start();
    s.last().open();
    await vi.advanceTimersByTimeAsync(STALE_MS - 1000);
    s.last().push('event: ping\ndata: {}\n\n');
    await vi.advanceTimersByTimeAsync(STALE_MS - 1000);
    expect(s.last().signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(2000);
    expect(s.conns[0].signal.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(s.conns.length).toBe(2);
    w.stop();
  });

  test('an older server (404 on the first load): unsupported, nothing more is asked', async () => {
    const { w, s, deps } = setup({ getStorage: vi.fn(async () => Promise.reject(new HttpError(404))) });
    await w.start();
    expect(w.state.phase).toBe('unsupported');
    expect(w.state.error).toBe(UNSUPPORTED_MESSAGE);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(s.conns.length).toBe(0);
    expect(deps.getImports).toHaveBeenCalledTimes(1);
  });

  test("offline: says it can't reach the server, retries more slowly, and recovers", async () => {
    let up = false;
    const { w, s, deps } = setup({
      getImports: vi.fn(async () => (up ? { active: mk(), recent: [] } : Promise.reject(new TypeError('Failed to fetch')))),
    });
    await w.start();
    expect(w.state.phase).toBe('offline');
    expect(w.state.error).toBe(OFFLINE_MESSAGE);
    await vi.advanceTimersByTimeAsync(POLL_MS); // 3 s
    await vi.advanceTimersByTimeAsync(2 * POLL_MS); // then 6 s
    expect(deps.getImports).toHaveBeenCalledTimes(3);
    up = true;
    await vi.advanceTimersByTimeAsync(4 * POLL_MS); // then 12 s
    expect(w.state.phase).not.toBe('offline');
    expect(w.state.active?.id).toBe('imp-1');
    expect(w.state.storage).not.toBeNull();
    expect(s.conns.length).toBe(1); // the stream is tried again
    w.stop();
  });

  test('stop() closes the stream and every timer; start() resumes', async () => {
    const { w, s, deps } = setup();
    await w.start();
    s.last().fail(new TypeError('network error'));
    await vi.advanceTimersByTimeAsync(0);
    w.stop();
    const calls = deps.getImports.mock.calls.length;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(deps.getImports.mock.calls.length).toBe(calls);
    expect(s.conns.length).toBe(1);
    await w.start();
    expect(s.conns.length).toBe(2);
    w.stop();
    expect(s.last().signal.aborted).toBe(true);
  });

  test('a revoked key (401) stops everything', async () => {
    const { w, s } = setup();
    await w.start();
    s.last().fail(new HttpError(401));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(w.state.phase).toBe('refused');
    expect(s.conns.length).toBe(1);
  });
});

// ---------------------------------------------------------------- over HTTP, against a fake server

const URL_ = 'https://forecast.example.com';
const enc = new TextEncoder();

describe('HTTP calls', () => {
  let calls: { path: string; method: string; auth?: string; accept?: string }[] = [];
  let sse: ReadableStreamDefaultController<Uint8Array> | null = null;
  let old = false;

  beforeEach(async () => {
    await Preferences.clear();
    forecastServer.loaded = false;
    forecastServer.pairing = null;
    forecastServer.blocked = null;
    resetLaunchStateForTests();
    calls = [];
    old = false;
    (globalThis as any).fetch = vi.fn(async (url: string, init: any = {}) => {
      const u = new URL(url);
      const auth = init.headers?.Authorization;
      calls.push({ path: u.pathname, method: init.method ?? 'GET', auth, accept: init.headers?.Accept });
      const res = (status: number, body: any) => ({ ok: status < 400, status, json: async () => body });
      if (u.pathname === '/api/v1/health') return res(200, { ok: true, api_version: 1 });
      const role = auth === 'Bearer test-token' ? 'admin' : auth === 'Bearer chs_share' ? 'share' : null;
      if (!role) return res(401, {});
      if (u.pathname === '/api/v1/whoami') return res(200, { role, scopes: ['forecast'] });
      if (old) return res(404, { detail: 'Not Found' });
      if (role !== 'admin') return res(403, {});
      if (u.pathname === '/api/v1/admin/storage') return res(200, STORAGE);
      if (u.pathname === '/api/v1/admin/imports') return res(200, { active: mk(), recent: [] });
      if (u.pathname === '/api/v1/admin/imports/imp-1/cancel' && init.method === 'POST') return res(202, null);
      if (u.pathname === '/api/v1/admin/imports/events') {
        const body = new ReadableStream<Uint8Array>({ start: (c) => void (sse = c) });
        init.signal?.addEventListener('abort', () => sse?.error(new DOMException('aborted', 'AbortError')));
        return { ok: true, status: 200, body };
      }
      return res(404, {});
    });
  });

  test('admin: storage, imports and cancel, with the key', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    expect((await getStorage()).sftp.port).toBe(2222);
    expect((await getImports()).active?.id).toBe('imp-1');
    await cancelImport('imp-1');
    expect(calls.filter((c) => c.path.startsWith('/api/v1/admin'))).toEqual([
      expect.objectContaining({ path: '/api/v1/admin/storage', auth: 'Bearer test-token' }),
      expect.objectContaining({ path: '/api/v1/admin/imports' }),
      expect.objectContaining({ path: '/api/v1/admin/imports/imp-1/cancel', method: 'POST' }),
    ]);
  });

  test('the event stream over fetch: pieces split anywhere arrive as events, and abort closes it', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = new ImportWatcher({ state: emptyState(), withStorage: true });
    await w.start();
    await vi.waitFor(() => expect(w.state.phase).toBe('live'));
    const ev1 = ev({ files_done: 42 });
    sse!.enqueue(enc.encode(ev1.slice(0, 10)));
    sse!.enqueue(enc.encode(ev1.slice(10) + ': comment\n\nevent: ping\ndata: {}\n\n'));
    await vi.waitFor(() => expect(w.state.active?.files_done).toBe(42));
    const stream = calls.find((c) => c.path.endsWith('/events'))!;
    expect(stream.auth).toBe('Bearer test-token');
    expect(stream.accept).toBe('text/event-stream');
    w.stop();
    expect(w.state.phase).toBe('idle');
  });

  test('an older server: 404, unsupported', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    old = true;
    const w = new ImportWatcher({ state: emptyState() });
    await w.start();
    expect(w.state.phase).toBe('unsupported');
    expect(calls.some((c) => c.path.endsWith('/events'))).toBe(false);
  });

  test('a share key: refused before anything is sent', async () => {
    await pair(manualPairing(URL_, 'chs_share'));
    const n = calls.length;
    await expect(getStorage()).rejects.toThrow(/admin access key/);
    await expect(getImports()).rejects.toThrow(/admin access key/);
    await expect(cancelImport('imp-1')).rejects.toThrow(/admin access key/);
    await expect(openImportStream(new AbortController().signal, () => {}, () => {})).rejects.toThrow(/admin access key/);
    expect(calls.length).toBe(n);
  });

  test('plain http without the agreement: the stream refuses to send the key', async () => {
    forecastServer.loaded = true;
    forecastServer.pairing = { url: 'http://forecast.example.com', token: 'test-token', role: 'admin', pairedAt: 0 } as any;
    await expect(openImportStream(new AbortController().signal, () => {}, () => {})).rejects.toThrow(/unencrypted/);
    expect(calls.length).toBe(0);
  });
});
