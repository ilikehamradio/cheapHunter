// The guide screenshot script (scripts/dev/guide-screenshots.mjs) finds the pair screen's boxes by their aria-label.
// The key box was renamed ("Access key" to "Access key or pairing code"), which stopped the forecast shots: every
// aria-label the script looks for must still be in the pair screen.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '../..');
const script = readFileSync(join(root, 'scripts/dev/guide-screenshots.mjs'), 'utf8');
const pairPage = readFileSync(join(root, 'src/views/ForecastPairPage.vue'), 'utf8');

describe('guide screenshot selectors', () => {
  test('the Type the address boxes the script fills are on the pair screen', () => {
    const labels = [...script.matchAll(/input\[aria-label="([^"]+)"\]/g)].map((m) => m[1]);
    // the Type the address step's two boxes (the script's other labels belong to other screens)
    for (const l of ['Server address', 'Access key or pairing code']) {
      expect(labels).toContain(l);
      expect(pairPage).toContain(`aria-label="${l}"`);
    }
    expect(labels).not.toContain('Access key');
  });
});
