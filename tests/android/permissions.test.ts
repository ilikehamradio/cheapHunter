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
