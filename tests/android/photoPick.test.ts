/**
 * Upload's photo picker on Android (PhotoPickPlugin.java), read from the source like the other Android tests: no
 * device or emulator runs in the suite. What it pins down: a whole card of photos never holds the app still (the
 * work is off the main thread, one lookup a photo, and no photo is opened), the page hears progress, a cancel
 * says "canceled" (the page's cancel handling), and no new permission is asked for.
 */
import { readFileSync } from 'node:fs';

const dir = 'android/app/src/main/java/com/cheaphunter/app/';
const src = readFileSync(dir + 'PhotoPickPlugin.java', 'utf8');
const code = src.replace(/\/\*\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, ""); // javadoc and whole-line comments ("*/*" in the code is not a comment)

test('registered with the app, under the name the page asks for', () => {
  expect(readFileSync(dir + 'MainActivity.java', 'utf8')).toContain('registerPlugin(PhotoPickPlugin.class);');
  expect(code).toContain('@CapacitorPlugin(name = "PhotoPick")');
  expect(readFileSync('src/lib/platform/pickers.ts', 'utf8')).toContain("registerPlugin<PhotoPickPlugin>('PhotoPick')");
});

test('the system picker, many files, only types the page names', () => {
  expect(code).toContain('new Intent(Intent.ACTION_GET_CONTENT)');
  expect(code).toContain('i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)');
  expect(code).toContain('Intent.EXTRA_MIME_TYPES');
});

test('the selection is read off the main thread, one lookup a photo, and no photo is ever opened or decoded', () => {
  expect(code).toMatch(/io\.execute\(\(\) -> describe\(call, uris\)\)/);
  expect(code.match(/\.query\(/g)).toHaveLength(1);
  expect(code).toContain('new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE }');
  for (const slow of ['openInputStream', 'BitmapFactory', 'MediaMetadataRetriever', 'openFileDescriptor', 'Base64']) expect(code, slow).not.toContain(slow);
});

test('progress reaches the page, never as a flood, and always with the last photo', () => {
  expect(code).toContain('notifyListeners("progress", p)');
  expect(code).toMatch(/now - last >= PROGRESS_EVERY_MS \|\| n \+ 1 == total/);
});

test('a cancel, an empty answer and a failure each answer the page (never left hanging), the cancel in the words it knows', () => {
  expect(code.match(/call\.reject\("pickFiles canceled\."\)/g)).toHaveLength(2);
  expect(code).toContain('catch (Exception | OutOfMemoryError e)');
  expect(code).toContain('call.reject("Couldn\'t read the photos you picked.")');
  expect(code).toContain('call.reject("This phone has no app to pick files with.")');
  expect(code).toContain('if (call == null) return;');
});

test('nothing leaves the phone here and no permission is added for it', () => {
  for (const net of ['HttpURLConnection', 'java.net', 'Socket', 'WebView']) expect(code, net).not.toContain(net);
  // the system picker hands over what was picked: the plugin asks for no permission of its own
  for (const p of ['@Permission', 'requestPermission', 'checkSelfPermission', 'Manifest.permission']) expect(code, p).not.toContain(p);
});
