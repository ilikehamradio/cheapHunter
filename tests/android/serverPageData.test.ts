// Server settings (ServerPageActivity) leaves nothing of the server page behind: Done, leaving the screen, unpairing
// and pairing another server clear its sign-in cookies and everything it saved (last camera, selection, theme), for
// the server's own address only, never the app's own pages, and without fetching anything.
import { readFileSync } from 'node:fs';

const dir = 'android/app/src/main/java/com/cheaphunter/app/';
const raw = (f: string) => readFileSync(dir + f, 'utf8');
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/ \/\/ .*$/gm, '');
const data = code(raw('ServerPageData.java'));
const page = code(raw('ServerPageActivity.java'));
const plugin = code(raw('ServerPagePlugin.java'));

describe('Server settings site data', () => {
  test('cookies, then the origin, then the page storage from inside that origin', () => {
    expect(data).toMatch(/cm\.setCookie\(o \+ "\/", name \+ "=; Max-Age=0; Path=\/"\)/);
    expect(data).toMatch(/COOKIES = \{ "chf_app", "chf_token" \}/);
    expect(data).toMatch(/WebStorage\.getInstance\(\)\.deleteOrigin\(o\)/);
    expect(data).toMatch(/loadDataWithBaseURL\(o \+ "\/", WIPE, "text\/html", "utf-8", null\)/);
    for (const wipe of ['localStorage.clear()', 'sessionStorage.clear()', 'indexedDB.deleteDatabase', 'caches.delete']) expect(data).toContain(wipe);
  });

  test("never the app's own pages, never all data", () => {
    expect(raw('ServerPageData.java')).toMatch(/static final String APP_ORIGIN = "https:\/\/localhost";/);
    const i = data.indexOf('if (APP_ORIGIN.equals(o)) return;');
    expect(i).toBeGreaterThan(0);
    expect(i).toBeLessThan(data.indexOf('deleteOrigin'));
    expect(data).not.toMatch(/deleteAllData\(\)|removeAllCookies/);
  });

  test('the wiping WebView fetches nothing and goes away', () => {
    expect(data).toMatch(/setBlockNetworkLoads\(true\)/);
    expect(data).toMatch(/shouldInterceptRequest[\s\S]*?new WebResourceResponse\("text\/plain", "utf-8", 204/);
    expect(data).toMatch(/shouldOverrideUrlLoading[\s\S]*?return true;/);
    expect(data).toMatch(/w\.destroy\(\)/);
    expect(data).toMatch(/main\.postDelayed\(end, 5000\)/);
    expect(data).toMatch(/setAllowFileAccess\(false\)/);
  });

  test('Done and leaving the screen clear it, and so does the app (unpair, another server)', () => {
    expect(/private void clearOnce\(\) \{[\s\S]*?web\.loadUrl\("about:blank"\);\s*ServerPageData\.clear\(this, pageUrl\);/.test(page)).toBe(true);
    expect(/public void finish\(\) \{\s*clearOnce\(\);/.test(page)).toBe(true);
    expect(/protected void onDestroy\(\) \{\s*clearOnce\(\);/.test(page)).toBe(true);
    expect(plugin).toMatch(/public void clear\(PluginCall call\)[\s\S]*?executeOnMainThread\([\s\S]*?ServerPageData\.clear\(getContext\(\), url\)/);
    expect(page + plugin).not.toMatch(/clearCookies\(|clearSiteData\(/);
  });
});
