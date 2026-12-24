// Back from another app the screen must never stay black: MainActivity has the WebView draw again on resume, and if
// Android stopped the page's renderer while the app was away, it rebuilds the screen (a fresh WebView) instead of the
// whole app being closed.
import { readFileSync } from 'node:fs';

const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
const main = code(readFileSync('android/app/src/main/java/com/cheaphunter/app/MainActivity.java', 'utf8'));

describe('MainActivity resume and renderer recovery', () => {
  test('the WebView draws again on resume', () => {
    expect(main).toMatch(/public void onResume\(\)\s*\{\s*super\.onResume\(\);[\s\S]*?web\.post\(web::invalidate\)/);
  });

  test('a renderer that is gone rebuilds the screen and is reported handled (no app kill, no dead black WebView)', () => {
    expect(main).toMatch(/bridge\.addWebViewListener\(new RendererRecovery\(this\)\)/);
    expect(main).toMatch(/class RendererRecovery extends WebViewListener/);
    expect(main).toMatch(/public boolean onRenderProcessGone\(WebView view, RenderProcessGoneDetail detail\)\s*\{[\s\S]*?activity::recreate[\s\S]*?return true;/);
  });

  test('the listener is added after the bridge exists (after super.onCreate)', () => {
    expect(main.indexOf('super.onCreate(savedInstanceState)')).toBeLessThan(main.indexOf('addWebViewListener'));
  });
});
