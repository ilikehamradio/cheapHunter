import { Capacitor } from '@capacitor/core';
import { IonicVue } from '@ionic/vue';
import { createApp } from 'vue';
import App from './App.vue';
import { initAutoBackup } from './lib/autoBackup';
import { getDb } from './lib/db';
import { listenForSharedLocations } from './lib/incomingLocation';
import { downloads } from './lib/regions';
import { loadSettings } from './lib/settings';
import { installResumeRecovery } from './lib/resumeRecovery';
import { setSystemScreenHint } from './lib/platform/systemScreen';
import { presentToast } from './composables/dialogs';
import { initTheme } from './lib/theme';
import { tracking } from './lib/tracking';
import { router } from './router';

import '@ionic/vue/css/core.css';
import '@ionic/vue/css/normalize.css';
import '@ionic/vue/css/structure.css';
import '@ionic/vue/css/typography.css';
import '@ionic/vue/css/palettes/dark.class.css';
import 'maplibre-gl/dist/maplibre-gl.css';
import './theme/app.css';

async function boot() {
  const app = createApp(App).use(IonicVue, { mode: 'md' }).use(router);
  // settings first (the disclaimer gate needs them), then the database
  await loadSettings();
  initTheme();
  await getDb();
  await downloads.refresh();
  await tracking.init().catch(() => {});
  await router.isReady();
  app.mount('#app');
  // a slow system screen asked for from a menu (no button left to carry a spinner): a small line says it's coming
  setSystemScreenHint({ show: (message) => presentToast({ message, duration: 4000 }) });
  // back from another app: never a black or empty screen
  installResumeRecovery();
  // links / text other apps send to Cheap Hunter (Android "open with" and share sheet)
  listenForSharedLocations(router);
  // Android: back up to the file the user chose when their data changed
  void initAutoBackup();
}

// web app (iPhone home screen): cache the app so it opens without signal
if (import.meta.env.PROD && !Capacitor.isNativePlatform() && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
}

boot().catch((e) => {
  // the error's words as text, never as markup (they can carry a file or database's contents)
  const box = document.createElement('div');
  box.style.cssText = 'padding:24px;font-family:sans-serif;background:#2f5d3a;color:#fff;position:fixed;inset:0';
  box.textContent = `Startup failed: ${String(e?.message ?? e)}`;
  document.body.replaceChildren(box);
});
