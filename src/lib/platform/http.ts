/**
 * JSON GET that works for any public server.
 * On a phone it goes through the native HTTP stack (CapacitorHttp), so servers that
 * don't send CORS headers still work; in a browser (dev) it's plain fetch.
 */
import { Capacitor, CapacitorHttp } from '@capacitor/core';

export class HttpError extends Error {
  status: number;
  constructor(status: number) {
    super(`HTTP ${status}`);
    this.status = status;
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

export async function getJson(url: string, opts: { headers?: Record<string, string>; timeoutMs?: number; signal?: AbortSignal } = {}): Promise<any> {
  const timeoutMs = opts.timeoutMs ?? 30000;
  if (Capacitor.isNativePlatform()) {
    const res = await abortable(
      CapacitorHttp.get({ url, headers: opts.headers, connectTimeout: timeoutMs, readTimeout: timeoutMs, responseType: 'json' }),
      opts.signal,
    );
    if (res.status >= 400) throw new HttpError(res.status);
    return typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
  }
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  opts.signal?.addEventListener('abort', onAbort);
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: opts.headers });
    if (!res.ok) throw new HttpError(res.status);
    return await res.json();
  } catch (e) {
    if (opts.signal?.aborted) throw new Error('Cancelled');
    throw e;
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onAbort);
  }
}
