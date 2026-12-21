// The Android network security config: plain http must be possible (the forecast server's agreed http origins;
// found broken on an emulator: Android 9+ blocks all cleartext by default), and user-installed CAs only in debug.
import { readFileSync } from 'node:fs';

const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
const nsc = readFileSync('android/app/src/main/res/xml/network_security_config.xml', 'utf8');
const strip = (s: string) => s.replace(/<!--[\s\S]*?-->/g, '');

test('the manifest uses the network security config', () => {
  expect(manifest).toMatch(/android:networkSecurityConfig="@xml\/network_security_config"/);
  expect(manifest).not.toMatch(/usesCleartextTraffic="false"/);
});

test('cleartext is allowed (the app itself decides which http origins may get a key)', () => {
  expect(strip(nsc)).toMatch(/<base-config cleartextTrafficPermitted="true">/);
});

test('release builds trust system CAs only; user CAs only in debug-overrides', () => {
  const body = strip(nsc);
  const debug = /<debug-overrides>([\s\S]*?)<\/debug-overrides>/.exec(body)?.[1] ?? '';
  const outside = body.replace(/<debug-overrides>[\s\S]*?<\/debug-overrides>/, '');
  expect(debug).toMatch(/<certificates src="user" \/>/);
  expect(outside).not.toMatch(/src="user"/);
  expect(outside).toMatch(/<certificates src="system" \/>/);
});
