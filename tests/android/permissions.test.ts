// Android permissions: libraries can add their own to the merged manifest. Ones the app never uses are removed
// with tools:node="remove" (androidx.biometric, pulled in by the SQLite plugin, adds two).
import { readFileSync } from 'node:fs';

const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8').replace(/<!--[\s\S]*?-->/g, '');

test('the manifest declares the tools namespace', () => {
  expect(manifest).toMatch(/xmlns:tools="http:\/\/schemas\.android\.com\/tools"/);
});

test.each(['USE_BIOMETRIC', 'USE_FINGERPRINT'])('%s from androidx.biometric is removed', (p) => {
  expect(manifest).toMatch(new RegExp(`<uses-permission android:name="android\\.permission\\.${p}" tools:node="remove" />`));
});

test('no photo-library permission: photos are picked with the system picker (A37)', () => {
  expect(manifest).not.toContain('READ_MEDIA_IMAGES');
  expect(manifest).not.toContain('READ_MEDIA_VIDEO');
  // only for Android 12 and older
  expect(manifest).toMatch(/READ_EXTERNAL_STORAGE" android:maxSdkVersion="32"/);
});

test("the app's FileProvider shares only the app's own folders, not shared storage (A37)", () => {
  const paths = readFileSync('android/app/src/main/res/xml/file_paths.xml', 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  expect(paths).not.toMatch(/<external-path|<root-path|<external-media-path/);
  expect(paths).toContain('<files-path name="app_files" path="." />');
  expect(paths).toContain('<cache-path');
});
