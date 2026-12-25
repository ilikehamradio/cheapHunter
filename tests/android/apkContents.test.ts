// What goes into the APK: the built web app without its source maps (about 8 MB unpacked, 2 MB in the APK),
// which nothing on the phone reads. The web app's workflow drops them the same way.
import { readFileSync } from 'node:fs';

const android = readFileSync('.github/workflows/android.yml', 'utf8');

test('the Android build deletes the source maps after building and before copying the web app in', () => {
  const build = android.indexOf('npm run build');
  const drop = android.indexOf("find dist -name '*.map' -delete");
  const sync = android.indexOf('npx cap sync android');
  expect(build).toBeGreaterThan(-1);
  expect(drop).toBeGreaterThan(build);
  expect(sync).toBeGreaterThan(drop);
});
