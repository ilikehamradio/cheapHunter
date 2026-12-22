// Android System WebView asks Google's autofill server (content-autofill.googleapis.com) about a text box as soon as
// one is used (found on an emulator: place search). setImportantForAutofill, setSaveFormData(false), autocomplete="off"
// and Android's autofill setting didn't stop it; a WebView proxy override that sends only that host to a closed local
// port does. These checks keep that block in place, ahead of every WebView, and the privacy wording in step with it.
import { readFileSync } from 'node:fs';

const dir = 'android/app/src/main/java/com/cheaphunter/app/';
const read = (f: string) => readFileSync(f, 'utf8');
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
const block = code(read(dir + 'WebViewAutofillBlock.java'));
const main = code(read(dir + 'MainActivity.java'));
const serverPage = code(read(dir + 'ServerPageActivity.java'));

describe('WebViewAutofillBlock', () => {
  test('sends only the autofill host, and nothing else, to a closed local port', () => {
    expect(block).toMatch(/HOST = "content-autofill\.googleapis\.com"/);
    expect(block).toMatch(/CLOSED_PROXY = "127\.0\.0\.1:9"/);
    expect(block).toMatch(/\.addProxyRule\(CLOSED_PROXY\)/);
    expect(block).toMatch(/\.addBypassRule\(HOST\)/);
    // reverse bypass: the bypass list is the list that uses the proxy; everything else stays direct
    expect(block).toMatch(/\.setReverseBypassEnabled\(true\)/);
    // no implicit rules, or localhost (the dev server) would be sent to the closed port too
    expect(block).toMatch(/\.removeImplicitRules\(\)/);
    expect(block.match(/addBypassRule\(/g)).toHaveLength(1);
    expect(block.match(/addProxyRule\(/g)).toHaveLength(1);
    expect(block).not.toMatch(/addDirect\(/);
  });

  test('checks the WebView supports it first', () => {
    expect(block).toMatch(/isFeatureSupported\(WebViewFeature\.PROXY_OVERRIDE\)/);
    expect(block).toMatch(/isFeatureSupported\(WebViewFeature\.PROXY_OVERRIDE_REVERSE_BYPASS\)/);
  });

  test('the main activity applies it before the bridge creates its WebView', () => {
    const apply = main.indexOf('WebViewAutofillBlock.apply()');
    expect(apply).toBeGreaterThan(-1);
    expect(apply).toBeLessThan(main.indexOf('super.onCreate('));
  });

  test('Server settings applies it before its WebView is made', () => {
    const apply = serverPage.indexOf('WebViewAutofillBlock.apply()');
    expect(apply).toBeGreaterThan(-1);
    expect(apply).toBeLessThan(serverPage.indexOf('new WebView('));
  });

  test('the app depends on androidx.webkit directly (Capacitor keeps its copy off the app classpath)', () => {
    expect(read('android/app/build.gradle')).toMatch(/implementation "androidx\.webkit:webkit:\$androidxWebkitVersion"/);
  });
});

describe('privacy wording', () => {
  test.each(['src/views/PrivacyPage.vue', 'README.md'])('%s discloses the WebView autofill request and the block', (f) => {
    const t = read(f).replace(/\s+/g, ' ');
    expect(t).toMatch(/Android System WebView/);
    expect(t).toMatch(/content-autofill\.googleapis\.com/);
    expect(t).toMatch(/blocks that request on the phone/);
    expect(t).toMatch(/too old/);
    expect(t).toMatch(/not what you type/);
  });
});
