// Capacitor 9: the settings that keep every screen fitting as it did on Capacitor 8, the Android versions the app
// supports, and the release shrinking (R8) rules that keep every plugin whole.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
const read = (p: string) => readFileSync(p, 'utf8');
const main = code(read('android/app/src/main/java/com/cheaphunter/app/MainActivity.java'));
const vars = code(read('android/variables.gradle'));
const proguard = read('android/app/proguard-rules.pro')
  .split('\n')
  .filter((l) => !l.trim().startsWith('#'))
  .join('\n');

describe('system bars', () => {
  test('the app draws under the system bars on every Android version (Capacitor 9 needs it for its insets)', () => {
    expect(main).toMatch(/import androidx\.activity\.EdgeToEdge;/);
    expect(main.indexOf('super.onCreate(savedInstanceState)')).toBeGreaterThan(-1);
    expect(main.indexOf('EdgeToEdge.enable(this)')).toBeGreaterThan(main.indexOf('super.onCreate(savedInstanceState)'));
  });

  test("SystemBars keeps setting the --safe-area-inset-* variables (Capacitor 9's default sets none)", async () => {
    const config = (await import('../../capacitor.config')).default;
    expect(config.plugins?.SystemBars?.insetsHandling).toBe('css');
    // what reads them: the button-navigation backing and the toasts
    expect(read('src/App.vue')).toContain('--safe-area-inset-bottom');
    expect(read('src/theme/app.css')).toContain('var(--safe-area-inset-bottom');
  });
});

describe('Android versions', () => {
  const num = (k: string) => Number(vars.match(new RegExp(`${k}\\s*=\\s*(\\d+)`))?.[1]);

  test('Android 8.0 (API 26) and newer, built against API 37', () => {
    expect(num('minSdkVersion')).toBe(26);
    expect(num('compileSdkVersion')).toBe(37);
  });

  test('targets API 36 until the app asks for the Android 17 local network permission (home-network servers)', () => {
    expect(num('targetSdkVersion')).toBe(36);
    expect(code(read('android/app/build.gradle'))).toMatch(/targetSdkVersion rootProject\.ext\.targetSdkVersion/);
    expect(read('android/app/src/main/AndroidManifest.xml')).not.toContain('ACCESS_LOCAL_NETWORK');
  });

  test('the README says Android 8.0+', () => {
    expect(read('README.md')).toMatch(/\| \*\*Android\*\* 8\.0\+ \|/);
  });
});

describe('Cordova', () => {
  test('no Cordova project (the app has no Cordova plugins; Capacitor 9 leaves it out)', () => {
    expect(code(read('android/settings.gradle'))).not.toContain('capacitor-cordova-android-plugins');
    expect(code(read('android/app/build.gradle'))).not.toContain('capacitor-cordova-android-plugins');
  });
});

describe('R8 keep rules', () => {
  /** Java/Kotlin packages of every native plugin installed from npm. */
  function pluginPackages() {
    const out = new Set<string>();
    const scopes = ['@capacitor', '@capacitor-community', '@capawesome'];
    for (const scope of scopes) {
      const dir = join('node_modules', scope);
      if (!existsSync(dir)) continue;
      for (const name of readdirSync(dir)) {
        const src = join(dir, name, 'android', 'src', 'main');
        if (!existsSync(src)) continue;
        const walk = (d: string) => {
          for (const e of readdirSync(d, { withFileTypes: true })) {
            const p = join(d, e.name);
            if (e.isDirectory()) walk(p);
            else if (/\.(java|kt)$/.test(e.name)) {
              const m = read(p).match(/^package\s+([\w.]+)/m);
              if (m) out.add(m[1]);
            }
          }
        };
        walk(src);
      }
    }
    return [...out];
  }

  test('every plugin package is kept whole', () => {
    const kept = [...proguard.matchAll(/-keep class ([\w.]+)\.\*\* \{ \*; \}/g)].map((m) => m[1]);
    const pkgs = pluginPackages();
    expect(pkgs.length).toBeGreaterThan(10);
    for (const p of pkgs) expect(kept.some((k) => p === k || p.startsWith(`${k}.`)), p).toBe(true);
  });

  test("Ionic's native libraries (Gson data classes) and Capacitor stay kept", () => {
    expect(proguard).toContain('-keep class io.ionic.libs.** { *; }');
    expect(proguard).toContain('-keep class com.getcapacitor.** { *; }');
    expect(proguard).not.toContain('org.apache.cordova');
  });
});
