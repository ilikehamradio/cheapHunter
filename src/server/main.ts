/**
 * The server shell's start: the CheapHunter app served by a CheapHunter Forecast server from its own origin.
 * No database, no service worker, no map: see vite.server.config.ts.
 */
import { IonicVue } from '@ionic/vue';
import { createApp } from 'vue';
import { installFocusRing } from '../lib/focusRing';
import { loadSettings } from '../lib/settings';
import { initTheme } from '../lib/theme';
import ServerApp from './ServerApp.vue';
import { startHost } from './host';
import { router, setupGate } from './router';
import { bootFailedHtml } from './bootFailed';
import { fetchMainScreens, watchLoading } from './loading';
import { loadLook } from './look';

import '@ionic/vue/css/core.css';
import '@ionic/vue/css/normalize.css';
import '@ionic/vue/css/structure.css';
import '@ionic/vue/css/typography.css';
import '@ionic/vue/css/palettes/dark.class.css';
import '../theme/app.css';
import './shell.css';

async function boot() {
  installFocusRing();
  // a service worker left by anything else under this path would serve old code against a newer server
  void navigator.serviceWorker
    ?.getRegistrations?.()
    .then((rs) => rs.filter((r) => new URL(r.scope).pathname.startsWith(import.meta.env.BASE_URL)).forEach((r) => void r.unregister()))
    .catch(() => {});
  await loadSettings();
  loadLook();
  initTheme();
  const state = await startHost();
  if (state.kind === 'setup') setupGate.needed = true; // no owner yet: every address opens first-run setup
  const app = createApp(ServerApp).use(IonicVue, { mode: 'md' }).use(router);
  if (state.kind === 'signin' && state.message) sessionStorage.setItem('chf-next-msg', state.message);
  else if (state.kind === 'ready') sessionStorage.removeItem('chf-next-msg'); // signed in already: a note for the sign-in screen is out of date
  watchLoading(router);
  await router.isReady();
  app.mount('#app');
  setTimeout(() => fetchMainScreens(router), 1500);
}

boot().catch((e) => {
  document.body.innerHTML = bootFailedHtml(String(e?.message ?? e));
});
