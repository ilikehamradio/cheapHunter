// Shared test setup: real SQL on node:sqlite, in-memory files, no native plugins.
import { beforeEach, vi } from 'vitest';
import { resetDbForTests } from '../src/lib/db';
import { setSqlOpener } from '../src/lib/platform/sql';
import { resetFakeFiles } from './helpers/fakeFiles';
import { openNodeDb, resetNodeDbs } from './helpers/nodeSql';

vi.mock('../src/lib/platform/files', () => import('./helpers/fakeFiles'));

setSqlOpener(openNodeDb);

beforeEach(() => {
  resetNodeDbs();
  resetDbForTests();
  resetFakeFiles();
});

// No test ever uses the network: a test that needs a server answers its own fetch. One that forgets fails here, at
// once, instead of asking a real address.
// Runs asked for by hand against a named server or the public sources (LIVE=1, FORECAST_E2E_URL) keep the real one.
if (process.env.LIVE !== '1' && !process.env.FORECAST_E2E_URL)
  globalThis.fetch = (async (input: unknown) => {
    throw new TypeError(`Tests never use the network: ${String((input as { url?: string })?.url ?? input)} was asked for with no fake fetch in place.`);
  }) as typeof fetch;

// Nothing is painted in tests: "after the next painted frame" (lib/platform/systemScreen.ts and others) is the next
// microtask, so a test's flushPromises() carries a tap through to the picker call. Fake timers still replace this.
globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
  queueMicrotask(() => cb(0));
  return 0;
}) as typeof requestAnimationFrame;

// The other ways out are closed too (review round 2, N5): no app code or test uses them today, and one that starts
// to must answer itself. XMLHttpRequest and WebSocket in the page's world, and every socket Node would open
// (node:http, node:https and anything built on them).
if (process.env.LIVE !== '1' && !process.env.FORECAST_E2E_URL) {
  const closed = (what: string) =>
    class {
      constructor(...args: unknown[]) {
        throw new TypeError(`Tests never use the network: ${what} was asked for${args.length ? ` (${String(args[0]).slice(0, 200)})` : ''} with no fake in place.`);
      }
    };
  for (const name of ['XMLHttpRequest', 'WebSocket', 'EventSource'] as const) {
    (globalThis as Record<string, unknown>)[name] = closed(name);
    if (typeof window !== 'undefined') (window as unknown as Record<string, unknown>)[name] = closed(name);
  }
  const net = await import('node:net');
  net.Socket.prototype.connect = function () {
    throw new TypeError('Tests never use the network: a socket was asked for with no fake in place.');
  } as typeof net.Socket.prototype.connect;
}
