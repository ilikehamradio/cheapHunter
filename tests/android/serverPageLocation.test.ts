/**
 * Server settings inside the app: the page's "Use my location" (M6). Read from the source, like the other Android
 * tests here: no device or emulator runs in the suite. What it pins down:
 *   - only the paired server's own address is ever asked about, any other is refused without a question;
 *   - the answer is never remembered past the screen (retain = false);
 *   - the app's question goes away when the page withdraws its request, so no "Allow" is left that does nothing.
 */
import { readFileSync } from 'node:fs';

const src = readFileSync('android/app/src/main/java/com/cheaphunter/app/ServerPageActivity.java', 'utf8');
const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
const body = (name: string) => {
  const at = code.indexOf(name);
  expect(at, name).toBeGreaterThan(-1);
  let depth = 0;
  for (let i = code.indexOf('{', at); i < code.length; i++) {
    if (code[i] === '{') depth++;
    else if (code[i] === '}' && --depth === 0) return code.slice(at, i + 1);
  }
  throw new Error(`no end of ${name}`);
};

test('another address is refused before any question is shown', () => {
  const show = body('public void onGeolocationPermissionsShowPrompt(');
  const refuse = show.indexOf('callback.invoke(o, false, false)');
  expect(show).toMatch(/!origin\.equals\(origin\(Uri\.parse\(o\)\)\)/);
  expect(refuse).toBeGreaterThan(-1);
  expect(refuse).toBeLessThan(show.indexOf('askGeo('));
});

test('the answer is given once and never kept (retain = false)', () => {
  const answer = body('private void answerGeo(boolean allow)');
  expect(answer).toMatch(/cb\.invoke\(o, allow, false\)/);
  expect(answer).toMatch(/geoCallback = null;/);
  expect(code).not.toMatch(/\.invoke\([^)]*,\s*true\s*\)/); // no call that remembers the answer
});

test('the page withdrawing its request takes the question off the screen too', () => {
  expect(body('public void onGeolocationPermissionsHidePrompt()')).toMatch(/answerGeo\(false\)/);
  const ask = body('private void askGeo(');
  expect(ask).toMatch(/geoDialog = new AlertDialog\.Builder\(this\)/);
  const answer = body('private void answerGeo(boolean allow)');
  // taken down before the "nothing to answer" return, so it happens whether or not the request is still open
  const dismiss = answer.indexOf('shown.dismiss()');
  expect(dismiss).toBeGreaterThan(-1);
  expect(dismiss).toBeLessThan(answer.indexOf('if (geoCallback == null) return;'));
  expect(answer).toMatch(/geoDialog = null;/);
});

test('a newer question replaces an older one, and none outlives the screen', () => {
  const ask = body('private void askGeo(');
  expect(ask.indexOf('answerGeo(false)')).toBeLessThan(ask.indexOf('geoCallback = callback'));
  expect(body('protected void onDestroy()')).toMatch(/answerGeo\(false\)/);
});

test('Allow without the app\'s own location permission asks Android for it, and answers the page with what Android said', () => {
  expect(body('private void askGeo(')).toMatch(/if \(hasLocation\(\)\) answerGeo\(true\);\s*else askLocation\.launch\(/);
  expect(code).toMatch(/granted -> answerGeo\(hasLocation\(\)\)/);
});
