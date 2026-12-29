/**
 * Photos & storage on the paired forecast server (admin access key only): its drive, its SFTP inbox, SD-card auto-import,
 * and copies in progress, live while the screen is open.
 *
 *   GET  /api/v1/admin/storage               drive, SFTP inbox, SD import
 *   GET  /api/v1/admin/imports               {active, recent}
 *   GET  /api/v1/admin/imports/events        Server-Sent Events: `import` (an Import), `ping` every 15 s
 *   POST /api/v1/admin/imports/{id}/cancel   202
 *   POST /api/v1/admin/imports/{id}/camera   {camera, remember}: a card seen for the first time waits for this
 *
 * Text and numbers only: no photos are asked for or shown. Nothing here is saved on the phone; it lives in memory
 * while the screen is open. A share key never calls any of it (adminRequest refuses), and a server without these
 * (404) just says it needs an update.
 */
import { adminRequest, explainError, isConnectionFailure } from './forecastServer';
import { getJson, HttpError, postJson, streamText } from './platform/http';
import { SseParser } from './sse';

export type StorageInfo = {
  hardware: { model: string | null; is_pi: boolean };
  drive: { present: boolean; label: string | null; fs: string | null; total_bytes: number | null; free_bytes: number | null; low_space: boolean };
  sftp: { enabled: boolean; port: number; user: string | null; fingerprint: string | null };
  auto_import: { enabled: boolean; supported: boolean; reason: string | null };
};

/** 'cancelled' is spelled as the forecast server sends it (an API value): keep it. */
export type ImportState = 'detected' | 'copying' | 'verifying' | 'done' | 'failed' | 'cancelled';

export type Import = {
  id: string;
  source: 'sd' | 'sftp' | 'upload';
  card_label: string | null;
  camera: string | null;
  state: ImportState;
  files_total: number | null;
  files_done: number;
  files_skipped: number;
  /** uploads only: not a photo, too big, or not saved (newer servers) */
  files_failed: number;
  bytes_total: number | null;
  bytes_done: number;
  rate_bps: number | null;
  eta_s: number | null;
  started_at: string;
  finished_at: string | null;
  error: string | null;
  safe_to_remove: boolean;
};

export type ImportList = { active: Import | null; recent: Import[] };

const STATES: ImportState[] = ['detected', 'copying', 'verifying', 'done', 'failed', 'cancelled'];
export const isFinished = (s: ImportState) => s === 'done' || s === 'failed' || s === 'cancelled';

const str = (v: unknown, max = 200): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const bool = (v: unknown) => v === true;

/** Whatever the server sends, only the fields above, of the right types (and nothing secret, such as a password). */
export function normalizeStorage(raw: any): StorageInfo {
  const h = raw?.hardware ?? {},
    d = raw?.drive ?? {},
    s = raw?.sftp ?? {},
    a = raw?.auto_import ?? {};
  return {
    hardware: { model: str(h.model, 100), is_pi: bool(h.is_pi) },
    drive: {
      present: bool(d.present),
      label: str(d.label, 100),
      fs: str(d.fs, 20),
      total_bytes: num(d.total_bytes),
      free_bytes: num(d.free_bytes),
      low_space: bool(d.low_space),
    },
    sftp: { enabled: bool(s.enabled), port: num(s.port) ?? 22, user: str(s.user, 64), fingerprint: str(s.fingerprint, 200) },
    auto_import: { enabled: bool(a.enabled), supported: bool(a.supported), reason: str(a.reason, 300) },
  };
}

export function normalizeImport(raw: any): Import | null {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id || !STATES.includes(raw.state)) return null;
  return {
    id: raw.id.slice(0, 100),
    source: raw.source === 'sftp' || raw.source === 'upload' ? raw.source : 'sd',
    card_label: str(raw.card_label, 60),
    camera: str(raw.camera, 100),
    state: raw.state,
    files_total: num(raw.files_total),
    files_done: num(raw.files_done) ?? 0,
    files_skipped: num(raw.files_skipped) ?? 0,
    files_failed: num(raw.files_failed) ?? 0,
    bytes_total: num(raw.bytes_total),
    bytes_done: num(raw.bytes_done) ?? 0,
    rate_bps: num(raw.rate_bps),
    eta_s: num(raw.eta_s),
    started_at: str(raw.started_at, 40) ?? '',
    finished_at: str(raw.finished_at, 40),
    error: str(raw.error, 300),
    safe_to_remove: bool(raw.safe_to_remove),
  };
}

export function normalizeImports(raw: any): ImportList {
  const active = normalizeImport(raw?.active);
  const recent = (Array.isArray(raw?.recent) ? raw.recent : []).map(normalizeImport).filter((i: Import | null): i is Import => !!i);
  return { active: active && !isFinished(active.state) ? active : null, recent: recent.slice(0, MAX_RECENT) };
}

export const MAX_RECENT = 10;

// ---------------------------------------------------------------- API (admin only)

const TIMEOUT = 15000;

export async function getStorage(): Promise<StorageInfo> {
  const r = await adminRequest('/admin/storage');
  return normalizeStorage(await getJson(r.url, { headers: r.headers, timeoutMs: TIMEOUT }));
}

export async function getImports(): Promise<ImportList> {
  const r = await adminRequest('/admin/imports');
  return normalizeImports(await getJson(r.url, { headers: r.headers, timeoutMs: TIMEOUT }));
}

export async function cancelImport(id: string): Promise<void> {
  const r = await adminRequest(`/admin/imports/${encodeURIComponent(id)}/cancel`);
  await postJson(r.url, {}, { headers: r.headers, timeoutMs: TIMEOUT });
}

/** Which camera a card seen for the first time is from: the server remembers it, and the copy starts. */
export async function pickCardCamera(id: string, camera: string): Promise<void> {
  const r = await adminRequest(`/admin/imports/${encodeURIComponent(id)}/camera`);
  await postJson(r.url, { camera, remember: true }, { headers: r.headers, timeoutMs: TIMEOUT });
}

/** Opens the event stream; resolves when the server closes it. */
export async function openImportStream(signal: AbortSignal, onOpen: () => void, onChunk: (t: string) => void): Promise<void> {
  const r = await adminRequest('/admin/imports/events');
  await streamText(r.url, { headers: r.headers, signal, onOpen, onChunk });
}

// ---------------------------------------------------------------- plain words

export const UNSUPPORTED_MESSAGE = "Your server doesn't support this yet — update it.";
export const OFFLINE_MESSAGE = "Can't reach your server. Check your signal, or that the server is on.";

const card = (i: Pick<Import, 'card_label'>) => (i.card_label ? `card ${i.card_label}` : 'the card');

/** A card the server hasn't seen before: nothing is copied until the owner says which camera it's from. */
export const needsCamera = (i: Import) => i.source === 'sd' && i.state === 'detected' && !i.camera;

/** What a copy is doing, in a few plain words. */
export function stateText(i: Import): string {
  const sd = i.source === 'sd';
  switch (i.state) {
    case 'detected':
      if (needsCamera(i)) return `Found ${card(i)}. Which camera is it from?`;
      return sd ? `Found ${card(i)}. Getting ready…` : 'New photos in the SFTP inbox. Getting ready…';
    case 'copying':
      if (i.source === 'upload') return 'Receiving uploaded photos…';
      return sd ? `Copying photos from ${card(i)}…` : 'Moving photos from the SFTP inbox…';
    case 'verifying':
      return 'Checking copies…';
    case 'done':
      return sd ? (i.safe_to_remove ? 'Done — safe to remove the card' : "Done. Don't remove the card yet") : 'Done';
    case 'failed':
      return `Failed: ${i.error ?? 'something went wrong'}`;
    case 'cancelled':
      return sd && i.safe_to_remove ? 'Stopped — safe to remove the card' : 'Stopped';
  }
}

/** 0..1, from bytes when the total is known, else from files; null when there's nothing to go on yet. */
export function progress(i: Import): number | null {
  if (i.state === 'done') return 1;
  if (i.bytes_total) return Math.min(1, i.bytes_done / i.bytes_total);
  if (i.files_total) return Math.min(1, (i.files_done + i.files_skipped) / i.files_total);
  return null;
}

export const percent = (i: Import) => {
  const p = progress(i);
  return p === null ? null : `${Math.floor(p * 100)}%`;
};

export function fmtBytes(n: number | null | undefined): string {
  if (n === null || n === undefined) return '?';
  const units = ['bytes', 'KB', 'MB', 'GB', 'TB'];
  let v = n,
    u = 0;
  while (v >= 1000 && u < units.length - 1) {
    v /= 1000;
    u++;
  }
  return u === 0 ? `${Math.round(v)} bytes` : `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[u]}`;
}

export function fmtEta(s: number | null | undefined): string | null {
  if (s === null || s === undefined) return null;
  if (s < 60) return 'less than a minute left';
  const m = Math.round(s / 60);
  if (m < 60) return `about ${m} min left`;
  const h = Math.floor(m / 60),
    r = m % 60;
  return `about ${h} h${r ? ` ${r} min` : ''} left`;
}

/** "Files: 42 of 310 · 3 already there" */
export function filesText(i: Import): string {
  const of = i.files_total !== null ? ` of ${i.files_total}` : '';
  return `Files: ${i.files_done}${of}${i.files_skipped ? ` · ${i.files_skipped} already on the drive` : ''}`;
}

/** A finished copy in the Recent list: "12 of 40 files · 28 already on the drive", "1 of 1 file". */
export function recentFilesText(i: Import): string {
  const n = i.files_total ?? i.files_done;
  const of = i.files_total !== null ? ` of ${i.files_total}` : '';
  return `${i.files_done}${of} ${n === 1 ? 'file' : 'files'}${i.files_skipped ? ` · ${i.files_skipped} already on the drive` : ''}`;
}

/** "12.3 MB/s · about 3 min left", or null when the server hasn't said. */
export function speedText(i: Import): string | null {
  if (isFinished(i.state)) return null;
  const parts = [i.rate_bps ? `${fmtBytes(i.rate_bps)}/s` : null, fmtEta(i.eta_s)].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

export const canCancel = (i: Import) => i.state === 'detected' || i.state === 'copying' || i.state === 'verifying';

/** The SD import line: on, off, or why it can't work on this server. */
export function autoImportText(a: StorageInfo['auto_import'], where = "on the server's web page"): { value: string; sub: string } {
  if (!a.supported)
    return { value: 'Not available', sub: a.reason ?? "This server can't see SD cards plugged into it (for example, it runs in a container without access to USB)." };
  if (!a.enabled) return { value: 'Off', sub: `Turn it on ${where}.` };
  return { value: 'On', sub: "Plug a camera's SD card into the server: its photos are copied to the drive on their own." };
}

/** Used part of the drive, 0..1, or null if unknown. */
export function usedShare(d: StorageInfo['drive']): number | null {
  if (!d.total_bytes || d.free_bytes === null) return null;
  return Math.min(1, Math.max(0, 1 - d.free_bytes / d.total_bytes));
}

// ---------------------------------------------------------------- live watcher

export type WatchPhase = 'idle' | 'loading' | 'live' | 'polling' | 'offline' | 'unsupported' | 'refused';

export type WatchState = {
  phase: WatchPhase;
  storage: StorageInfo | null;
  active: Import | null;
  recent: Import[];
  /** The last problem, in plain words. */
  error: string | null;
};

export type WatchDeps = {
  getStorage: () => Promise<StorageInfo>;
  getImports: () => Promise<ImportList>;
  openStream: (signal: AbortSignal, onOpen: () => void, onChunk: (t: string) => void) => Promise<void>;
};

/** Polling while the stream is down. */
export const POLL_MS = 3000;
/** Polling while the server can't be reached at all, growing to this. */
export const OFFLINE_POLL_MAX_MS = 30000;
/** Stream reconnects: 1 s, 2 s, 4 s… up to this. */
export const RECONNECT_MAX_MS = 30000;
/** No byte (not even the 15-second ping) for this long: the stream is dead. */
export const STALE_MS = 45000;

export const emptyState = (): WatchState => ({ phase: 'idle', storage: null, active: null, recent: [], error: null });

/**
 * Keeps `state` up to date while started: one load, then the event stream; when the stream fails it polls every
 * 3 s and retries the stream with backoff. stop() closes everything (screen hidden, app in the background).
 */
export class ImportWatcher {
  state: WatchState;
  private deps: WatchDeps;
  private withStorage: boolean;
  private running = false;
  /** Bumped on every start/stop, so late answers from an earlier run are dropped. */
  private gen = 0;
  private ctrl: AbortController | null = null;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private staleTimer: ReturnType<typeof setTimeout> | null = null;
  private attempts = 0;
  private offlineDelay = POLL_MS;
  private streamOff = false;
  private parser = new SseParser();

  constructor(opts: { state?: WatchState; deps?: Partial<WatchDeps>; withStorage?: boolean } = {}) {
    this.state = opts.state ?? emptyState();
    this.deps = { getStorage, getImports, openStream: openImportStream, ...opts.deps };
    this.withStorage = opts.withStorage ?? true;
  }

  get isRunning() {
    return this.running;
  }

  async start() {
    if (this.running) return;
    this.running = true;
    const gen = ++this.gen;
    this.attempts = 0;
    this.offlineDelay = POLL_MS;
    this.streamOff = false;
    if (this.state.phase === 'idle' || this.state.phase === 'unsupported' || this.state.phase === 'refused') this.state.phase = 'loading';
    const ok = await this.load(gen, this.withStorage);
    if (gen !== this.gen) return;
    if (ok) this.connect(gen);
    else if (this.state.phase === 'offline') this.schedulePoll(gen);
  }

  stop() {
    this.running = false;
    this.gen++;
    this.ctrl?.abort();
    this.ctrl = null;
    for (const t of [this.pollTimer, this.reconnectTimer, this.staleTimer]) if (t) clearTimeout(t);
    this.pollTimer = this.reconnectTimer = this.staleTimer = null;
    if (this.state.phase === 'live' || this.state.phase === 'polling' || this.state.phase === 'loading') this.state.phase = 'idle';
  }

  /** One update by GET (and the drive too, if asked). False if it failed; the phase says why. */
  private async load(gen: number, storage: boolean): Promise<boolean> {
    try {
      const [list, info] = await Promise.all([this.deps.getImports(), storage ? this.deps.getStorage() : Promise.resolve(null)]);
      if (gen !== this.gen) return false;
      this.state.active = list.active;
      this.state.recent = list.recent;
      if (info) this.state.storage = info;
      this.state.error = null;
      this.offlineDelay = POLL_MS;
      if (this.state.phase === 'loading' || this.state.phase === 'offline') this.state.phase = this.ctrl ? 'live' : 'polling';
      return true;
    } catch (e) {
      if (gen !== this.gen) return false;
      this.fail(e);
      return false;
    }
  }

  private fail(e: unknown) {
    if (e instanceof HttpError && e.status === 404) {
      this.state.phase = 'unsupported';
      this.state.error = UNSUPPORTED_MESSAGE;
      this.stop();
      this.state.phase = 'unsupported';
    } else if (e instanceof HttpError && (e.status === 401 || e.status === 403)) {
      this.state.error = explainError(e);
      this.stop();
      this.state.phase = 'refused';
    } else if (isConnectionFailure(e)) {
      this.state.phase = 'offline';
      this.state.error = OFFLINE_MESSAGE;
    } else {
      this.state.phase = 'offline';
      this.state.error = explainError(e);
    }
  }

  private connect(gen: number) {
    if (!this.running || gen !== this.gen || this.streamOff) return;
    const ctrl = new AbortController();
    this.ctrl = ctrl;
    this.parser.reset();
    this.touch(gen, ctrl);
    const wasDown = this.attempts > 0;
    this.deps
      .openStream(
        ctrl.signal,
        () => {
          if (gen !== this.gen) return;
          this.attempts = 0;
          this.stopPolling();
          this.state.phase = 'live';
          this.state.error = null;
          // catch up on anything missed while the stream was down
          if (wasDown) void this.load(gen, false);
        },
        (text) => {
          if (gen !== this.gen) return;
          this.touch(gen, ctrl);
          for (const ev of this.parser.feed(text)) if (ev.event === 'import') this.apply(ev.data);
        },
      )
      .then(
        () => this.dropped(gen, ctrl, null),
        (e) => this.dropped(gen, ctrl, e),
      );
  }

  /** Resets the "stream went quiet" timer. */
  private touch(gen: number, ctrl: AbortController) {
    if (this.staleTimer) clearTimeout(this.staleTimer);
    this.staleTimer = setTimeout(() => {
      if (gen === this.gen && this.ctrl === ctrl) ctrl.abort();
    }, STALE_MS);
  }

  private dropped(gen: number, ctrl: AbortController, e: unknown) {
    if (gen !== this.gen || this.ctrl !== ctrl) return;
    this.ctrl = null;
    if (this.staleTimer) clearTimeout(this.staleTimer);
    this.staleTimer = null;
    if (e instanceof HttpError && (e.status === 401 || e.status === 403)) return this.fail(e);
    // no event stream on this server (or proxy): polling only
    if (e instanceof HttpError && e.status === 404) this.streamOff = true;
    if (this.state.phase === 'live') this.state.phase = 'polling';
    this.attempts++;
    this.schedulePoll(gen, true);
    if (!this.streamOff) {
      const delay = Math.min(RECONNECT_MAX_MS, 1000 * 2 ** (this.attempts - 1));
      this.reconnectTimer = setTimeout(() => {
        this.reconnectTimer = null;
        this.connect(gen);
      }, delay);
    }
  }

  private schedulePoll(gen: number, now = false) {
    if (this.pollTimer || !this.running || gen !== this.gen) return;
    const delay = this.state.phase === 'offline' ? this.offlineDelay : POLL_MS;
    this.pollTimer = setTimeout(async () => {
      this.pollTimer = null;
      if (!this.running || gen !== this.gen || this.state.phase === 'live') return;
      const ok = await this.load(gen, this.withStorage && !this.state.storage);
      if (gen !== this.gen || !this.running) return;
      // back from offline: try the stream again
      if (ok && !this.ctrl && !this.reconnectTimer && !this.streamOff) this.connect(gen);
      if (!ok && this.state.phase === 'offline') this.offlineDelay = Math.min(OFFLINE_POLL_MAX_MS, this.offlineDelay * 2);
      if (ok && this.state.phase === 'offline') this.state.phase = 'polling';
      if (this.state.phase === 'polling' || this.state.phase === 'offline') this.schedulePoll(gen);
    }, now ? 0 : delay);
  }

  private stopPolling() {
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.pollTimer = null;
  }

  /** One `import` event. */
  private apply(data: string) {
    let raw: unknown;
    try {
      raw = JSON.parse(data);
    } catch {
      return;
    }
    const imp = normalizeImport(raw);
    if (!imp) return;
    const recent = this.state.recent.filter((r) => r.id !== imp.id);
    if (isFinished(imp.state)) {
      if (!this.state.active || this.state.active.id === imp.id) this.state.active = null;
      this.state.recent = [imp, ...recent].slice(0, MAX_RECENT);
      // the drive's free space changed
      if (this.withStorage && imp.state === 'done') {
        const gen = this.gen;
        void this.deps.getStorage().then(
          (s) => {
            if (gen === this.gen) this.state.storage = s;
          },
          () => {},
        );
      }
    } else {
      this.state.active = imp;
      this.state.recent = recent;
    }
  }
}
