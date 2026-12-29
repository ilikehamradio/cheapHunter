/** What the Android side takes from other apps' shares, read from the source (no device runs in the suite). */
import { readFileSync } from 'node:fs';

const dir = 'android/app/src/main/java/com/cheaphunter/app/';
const code = (f: string) => readFileSync(dir + f, 'utf8').replace(/\/\*\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const shared = code('SharedPhotos.java');
const incoming = code('IncomingLocationPlugin.java');
const pick = code('PhotoPickPlugin.java');
const main = code('MainActivity.java');
const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8').replace(/<!--[\s\S]*?-->/g, '');

test('the share sheet offers Cheap Hunter for images, one or many, and for text; not for every file', () => {
  const filters = [...manifest.matchAll(/<intent-filter[\s\S]*?<\/intent-filter>/g)].map((m) => m[0]);
  const images = filters.filter((f) => f.includes('image/*'));
  expect(images).toHaveLength(1);
  expect(images[0]).toContain('android.intent.action.SEND"');
  expect(images[0]).toContain('android.intent.action.SEND_MULTIPLE"');
  expect(manifest).not.toContain('mimeType="*/*"');
  expect(filters.some((f) => f.includes('PROCESS_TEXT') && f.includes('process_text_label'))).toBe(true);
});

test("only another app's content: addresses, never this app's own files, with limits", () => {
  expect(shared).toContain('ContentResolver.SCHEME_CONTENT.equals(u.getScheme())');
  expect(shared).toContain("a.substring(a.lastIndexOf('@') + 1)");
  expect(shared).toMatch(/!a\.equals\(pkg\) && !a\.startsWith\(pkg \+ "\."\) && !own\.contains\(a\)/);
  expect(shared).toMatch(/if \(ok\.size\(\) > MAX\)/);
  expect(shared).toContain('MAX_ADDRESS');
});

test('nothing is copied to the phone and no name is used as a path', () => {
  for (const x of ['FileOutputStream', 'openFileOutput', 'getCacheDir', 'getFilesDir', 'new File(', 'createTempFile']) {
    expect(shared, x).not.toContain(x);
    expect(pick, x).not.toContain(x);
  }
});

test('each share is given out once, and read off the main thread; one that never answers does not hold up the rest', () => {
  expect(shared).toContain('return WAITING.remove(id);');
  expect(incoming).toContain('WAITING.pollFirst()');
  expect(pick).toContain('sharedIo.execute(() -> describeShared(call, uris))');
  expect(pick).toContain('catch (TimeoutException e)');
  expect(pick).toContain('readers.shutdownNow()');
});

test('reopening from the recent apps, or after Android closed the app, does not open an old share again', () => {
  expect(main).toContain('FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY');
  expect(main).toMatch(/savedInstanceState != null \|\| fromRecents/);
  expect(main.indexOf('dropOldShare(savedInstanceState);')).toBeLessThan(main.indexOf('super.onCreate(savedInstanceState)'));
});

test("other apps' shares open in Cheap Hunter's own task, not inside the app that shared", () => {
  const activity = (name: string) => [...manifest.matchAll(/<activity\b(?:[^>]*\/>|[\s\S]*?<\/activity>)/g)].map((m) => m[0]).find((a) => a.includes(`android:name="${name}"`))!;
  // MainActivity takes only the launcher: started for a result, it would land in the sharing app's task
  expect([...activity('.MainActivity').matchAll(/<action android:name="([^"]+)"/g)].map((m) => m[1])).toEqual(['android.intent.action.MAIN']);
  const door = activity('.IncomingActivity');
  for (const a of ['VIEW', 'SEND', 'SEND_MULTIPLE', 'PROCESS_TEXT']) expect(door).toContain(`android.intent.action.${a}"`);
  expect(door).toContain('android:taskAffinity=""');
  const src = code('IncomingActivity.java');
  expect(src).toContain('to.setClass(this, MainActivity.class);');
  expect(src).toContain('to.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);');
  expect(src).toContain('finish();');
  // its own "open in a map app" must still leave Cheap Hunter out
  expect(incoming).toContain('new ComponentName(getContext(), IncomingActivity.class)');
});
