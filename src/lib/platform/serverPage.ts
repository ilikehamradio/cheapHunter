/**
 * Show a page of your own forecast server inside the app, signed in with a one-time code (Server settings).
 *
 * The code goes in the body of a POST, never in a web address, so it isn't kept in any history or server log; the
 * server swaps it for a short session cookie and moves on to a clean address. The admin access key itself never goes to
 * the page.
 *
 * Android: a screen of its own (native ServerPagePlugin, the system WebView: no new library). It resolves when that
 * screen closes, and clears the server's sign-in cookies then. In a browser (the web build): a new tab, sent the
 * same way (a form POST), which stays signed in until the app ends the session (unpairing, pairing again).
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { openSystemScreen } from './systemScreen';

type ServerPagePlugin = {
  open(o: { url: string; code: string; title: string; section?: string }): Promise<void>;
  clear(o: { url: string }): Promise<void>;
};

const ServerPage = registerPlugin<ServerPagePlugin>('ServerPage');

const native = () => Capacitor.getPlatform() === 'android';

/**
 * Opens `url` (a POST of `code=<code>`, and `section=<word>` to open one Settings section first, e.g. "location").
 * Resolves true once the in-app screen closes, false when it was a new tab.
 */
export async function openServerPage(url: string, code: string, title: string, section = ''): Promise<boolean> {
  if (!/^[a-z]{0,20}$/.test(section)) section = '';
  if (native()) {
    // a slow screen (it signs in first): asked for once, never stacked (systemScreen.ts)
    await openSystemScreen('server-page', () => ServerPage.open({ url, code, title, section }), { label: `Opening ${title}…` });
    return true;
  }
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = url;
  form.target = '_blank';
  form.rel = 'noopener';
  form.style.display = 'none';
  const field = document.createElement('input');
  field.type = 'hidden';
  field.name = 'code';
  field.value = code;
  form.appendChild(field);
  if (section) {
    const s = document.createElement('input');
    s.type = 'hidden';
    s.name = 'section';
    s.value = section;
    form.appendChild(s);
  }
  document.body.appendChild(form);
  try {
    form.submit();
  } finally {
    form.remove();
  }
  return false;
}

/** Forget the server page in the in-app web view (Android): its sign-in cookies and the data it saved there. */
export async function clearServerPage(url: string): Promise<void> {
  if (native()) await ServerPage.clear({ url }).catch(() => {});
}
