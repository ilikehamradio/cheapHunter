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
