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
