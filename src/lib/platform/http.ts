/**
 * JSON GET/POST that works for any public server.
 * On a phone it goes through the native HTTP stack (CapacitorHttp), so servers that
 * don't send CORS headers still work; in a browser (dev) it's plain fetch.
 */
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { inspectUrl } from './homeNetwork';

export class HttpError extends Error {
  status: number;
  /** The server's own explanation, when it sent one (FastAPI's {"detail": "..."}). */
  detail?: string;
  /** The whole JSON error body, when it was an object (e.g. the forecast server's {"setup_required": true}). */
  body?: Record<string, unknown>;
  constructor(status: number, detail?: string, body?: Record<string, unknown>) {
    super(`HTTP ${status}`);
    this.status = status;
    this.detail = detail;
    this.body = body;
  }
}

function abortable<T>(p: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return p;
  if (signal.aborted) return Promise.reject(new Error('Canceled'));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new Error('Canceled'));
    signal.addEventListener('abort', onAbort, { once: true });
    p.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

type Opts = { headers?: Record<string, string>; timeoutMs?: number; signal?: AbortSignal };

/** An error body as an object, from an object or a JSON string; undefined for anything else. */
const bodyOf = (data: any): Record<string, unknown> | undefined => {
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch {
      return undefined;
    }
  }
  return data && typeof data === 'object' && !Array.isArray(data) ? data : undefined;
};

const httpError = (status: number, data: any) => {
  const body = bodyOf(data);
  return new HttpError(status, typeof body?.detail === 'string' ? body.detail : undefined, body);
};

/**
 * A 200 answer that isn't JSON: a Wi-Fi sign-in page, a proxy's error page or the wrong address. Said in plain words,
 * not as the parser's "Unexpected token '<'".
 */
export class NotJson extends Error {
  constructor() {
    super("The server's answer wasn't readable: a web page came back instead of data. On public Wi-Fi, sign in to it in your browser first; otherwise check the address.");
  }
}

const parseJson = (text: string) => {
  try {
    return JSON.parse(text);
  } catch {
    throw new NotJson();
  }
};

/** Header names that carry a key or password. */
const CREDENTIAL_HEADERS = ['authorization', 'x-api-token', 'cookie'];

/**
 * A request that carries its own key never takes the browser's cookies along: on the server's own page a guest's
 * share-key request must not ride on the owner's sign-in cookie. Without a key, same-origin cookies only (the
 * server shell's owner session); another site's cookies are never sent.
 */
export const credentialsFor = (headers?: Record<string, string>): RequestCredentials =>
  headers && Object.keys(headers).some((h) => CREDENTIAL_HEADERS.includes(h.toLowerCase())) ? 'omit' : 'same-origin';

/**
 * Has the user agreed to send keys to this plain-http origin (scheme://host:port)? Set by the feature that asks
 * (lib/forecastServer.ts keeps the agreements in the database). Until then: no.
 */
let insecureOriginAllowed: (origin: string) => boolean | Promise<boolean> = () => false;
export function setInsecureOriginCheck(fn: (origin: string) => boolean | Promise<boolean>) {
  insecureOriginAllowed = fn;
}

export class InsecureRefused extends Error {}

/**
 * Last line of defense before a key leaves the phone: https only, or plain http to an origin the user agreed to
 * (exactly that scheme, host and port). Disguised or ambiguous addresses are refused either way.
 */
export async function assertSafeToSend(url: string, headers?: Record<string, string>) {
  if (!headers || !Object.keys(headers).some((h) => CREDENTIAL_HEADERS.includes(h.toLowerCase()))) return;
  const r = inspectUrl(url);
  if (!r.ok) throw new InsecureRefused(`Refusing to send a key to that address (${r.problem})`);
  if (r.url.protocol === 'https:') return;
  if (!(await insecureOriginAllowed(r.url.origin)))
    throw new InsecureRefused("Refusing to send a key over an unencrypted (http) connection you haven't agreed to");
}


async function requestJson(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, body: unknown, opts: Opts): Promise<any> {
  await assertSafeToSend(url, opts.headers);
  const timeoutMs = opts.timeoutMs ?? 30000;
  const headers = body === undefined ? opts.headers : { 'Content-Type': 'application/json', ...opts.headers };
  if (Capacitor.isNativePlatform()) {
    const res = await abortable(
      CapacitorHttp.request({ method, url, headers, data: body, connectTimeout: timeoutMs, readTimeout: timeoutMs, responseType: 'json' }),
      opts.signal,
    );
    if (res.status >= 400) throw httpError(res.status, res.data);
    if (res.data === '' || res.data == null) return null;
    return typeof res.data === 'string' ? parseJson(res.data) : res.data;
  }
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  opts.signal?.addEventListener('abort', onAbort);
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method,
      signal: ctrl.signal,
      headers,
      credentials: credentialsFor(headers),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!res.ok) {
      let data: unknown;
      try {
        data = await res.json();
      } catch {
        // no JSON body
      }
      throw httpError(res.status, data);
    }
    if (res.status === 204) return null;
    try {
      return await res.json();
    } catch (e) {
      if (opts.signal?.aborted || (e as Error)?.name === 'AbortError') throw e;
      throw new NotJson();
    }
  } catch (e) {
    if (opts.signal?.aborted) throw new Error('Canceled');
    throw e;
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onAbort);
  }
}

export function getJson(url: string, opts: Opts = {}): Promise<any> {
  return requestJson('GET', url, undefined, opts);
}

export function postJson(url: string, body: unknown, opts: Opts = {}): Promise<any> {
  return requestJson('POST', url, body, opts);
}

/** POST that answers with a file, into memory. A browser only (the phone app saves each photo by itself). */
export async function postForFile(url: string, body: unknown, opts: Opts = {}): Promise<Blob> {
  await assertSafeToSend(url, opts.headers);
  const headers = { 'Content-Type': 'application/json', ...opts.headers };
  const res = await fetch(url, { method: 'POST', body: JSON.stringify(body), signal: opts.signal, headers, credentials: credentialsFor(headers), cache: 'no-store' });
  if (!res.ok) throw httpError(res.status, await res.json().catch(() => undefined));
  return res.blob();
}

export function putJson(url: string, body: unknown, opts: Opts = {}): Promise<any> {
  return requestJson('PUT', url, body, opts);
}

export function patchJson(url: string, body: unknown, opts: Opts = {}): Promise<any> {
  return requestJson('PATCH', url, body, opts);
}

/** DELETE; resolves to null on 204 No Content. */
export function deleteJson(url: string, opts: Opts = {}): Promise<any> {
  return requestJson('DELETE', url, undefined, opts);
}

/** This phone or browser can't stream the answer (the caller polls instead). */
export class StreamUnavailable extends Error {}

/**
 * GET a streamed text answer (Server-Sent Events), handing over each piece as it arrives, until the server closes
 * it or `signal` aborts. Always the WebView's own fetch(), on a phone too: the native HTTP stack (CapacitorHttp)
 * only returns whole answers. On a phone that fetch needs the server to allow the app's origin (CORS) and https;
 * when it can't connect, the caller falls back to polling with getJson, which goes through the native stack.
 * The same key rules as every other request apply (assertSafeToSend).
 */
export async function streamText(
  url: string,
  opts: { headers?: Record<string, string>; signal: AbortSignal; onOpen?: () => void; onChunk: (text: string) => void; connectTimeoutMs?: number },
): Promise<void> {
  await assertSafeToSend(url, opts.headers);
  if (typeof fetch !== 'function' || typeof TextDecoder !== 'function') throw new StreamUnavailable('Streaming is not available here');
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  if (opts.signal.aborted) throw new Error('Canceled');
  opts.signal.addEventListener('abort', onAbort);
  const timer = setTimeout(() => ctrl.abort(), opts.connectTimeoutMs ?? 15000);
  try {
    const res = await fetch(url, { method: 'GET', signal: ctrl.signal, headers: { ...opts.headers, Accept: 'text/event-stream' }, cache: 'no-store' });
    clearTimeout(timer);
    if (!res.ok) {
      let data: unknown;
      try {
        data = await res.json();
      } catch {
        // no JSON body
      }
      throw httpError(res.status, data);
    }
    const reader = res.body?.getReader?.();
    if (!reader) throw new StreamUnavailable('Streaming is not available here');
    opts.onOpen?.();
    const dec = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const text = dec.decode(value, { stream: true });
      if (text) opts.onChunk(text);
    }
    const tail = dec.decode();
    if (tail) opts.onChunk(tail);
  } catch (e) {
    if (opts.signal.aborted) throw new Error('Canceled');
    throw e;
  } finally {
    clearTimeout(timer);
    opts.signal.removeEventListener('abort', onAbort);
  }
}

/** An image fetched with headers (never with a key in its address), as bytes in memory. */
export type ImageAnswer = { blob: Blob; headers: Record<string, string> };

const lowerKeys = (h: Record<string, string> | undefined) => Object.fromEntries(Object.entries(h ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]));

function base64Blob(b64: string, type: string): Blob {
  const bin = atob(b64.replace(/^data:[^,]*,/, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

/**
 * GET an image with headers (the key goes in Authorization, never in the address), into memory only. On a phone it
 * goes through the native HTTP stack (CapacitorHttp, which keeps no disk cache); in a browser, fetch() with
 * `noStore` skips the browser's HTTP cache. The same key rules as every other request (assertSafeToSend).
 */
export async function getImage(url: string, opts: Opts & { noStore?: boolean } = {}): Promise<ImageAnswer> {
  await assertSafeToSend(url, opts.headers);
  const timeoutMs = opts.timeoutMs ?? 30000;
  const headers = { Accept: 'image/jpeg, image/*', ...(opts.noStore ? { 'Cache-Control': 'no-store' } : {}), ...opts.headers };
  if (Capacitor.isNativePlatform()) {
    const res = await abortable(
      CapacitorHttp.request({ method: 'GET', url, headers, connectTimeout: timeoutMs, readTimeout: timeoutMs, responseType: 'blob' }),
      opts.signal,
    );
    if (res.status >= 400) throw httpError(res.status, res.data);
    const h = lowerKeys(res.headers);
    if (typeof res.data !== 'string' || !res.data) throw new Error('The server sent no picture.');
    return { blob: base64Blob(res.data, h['content-type'] || 'image/jpeg'), headers: h };
  }
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  opts.signal?.addEventListener('abort', onAbort);
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: 'GET', signal: ctrl.signal, headers, credentials: credentialsFor(headers), ...(opts.noStore ? { cache: 'no-store' as RequestCache } : {}) });
    if (!res.ok) {
      let data: unknown;
      try {
        data = await res.json();
      } catch {
        // no JSON body
      }
      throw httpError(res.status, data);
    }
    const h: Record<string, string> = {};
    res.headers?.forEach?.((v, k) => (h[k.toLowerCase()] = v));
    return { blob: await res.blob(), headers: h };
  } catch (e) {
    if (opts.signal?.aborted) throw new Error('Canceled');
    throw e;
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onAbort);
  }
}
