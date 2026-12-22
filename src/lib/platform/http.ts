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
  if (signal.aborted) return Promise.reject(new Error('Cancelled'));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new Error('Cancelled'));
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
 * Has the user agreed to send keys to this plain-http origin (scheme://host:port)? Set by the feature that asks
 * (lib/forecastServer.ts keeps the agreements in the database). Until then: no.
 */
let insecureOriginAllowed: (origin: string) => boolean | Promise<boolean> = () => false;
export function setInsecureOriginCheck(fn: (origin: string) => boolean | Promise<boolean>) {
  insecureOriginAllowed = fn;
}

export class InsecureRefused extends Error {}

/**
 * Last line of defence before a key leaves the phone: https only, or plain http to an origin the user agreed to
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


async function requestJson(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, body: unknown, opts: Opts): Promise<any> {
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
    if (opts.signal?.aborted) throw new Error('Cancelled');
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
  if (opts.signal.aborted) throw new Error('Cancelled');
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
    if (opts.signal.aborted) throw new Error('Cancelled');
    throw e;
  } finally {
    clearTimeout(timer);
    opts.signal.removeEventListener('abort', onAbort);
  }
}
