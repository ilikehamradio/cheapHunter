/**
 * Light / dark appearance (Settings → Appearance): "system" follows the phone.
 * Dark is the `ion-palette-dark` class on <html>, which switches both Ionic's palette and the
 * app's own colors (theme/app.css). The status bar / button-nav icons follow along.
 */
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { ref, watch } from 'vue';
import { settings } from './settings';

export type Appearance = 'system' | 'light' | 'dark';

/** True while the app is showing its dark colors. */
export const isDark = ref(false);

const media = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null);

export function resolveDark(appearance: Appearance, systemDark: boolean) {
  return appearance === 'dark' || (appearance === 'system' && systemDark);
}

function apply() {
  const dark = resolveDark(settings.appearance ?? 'system', media()?.matches ?? false);
  isDark.value = dark;
  document.documentElement.classList.toggle('ion-palette-dark', dark);
  if (Capacitor.isNativePlatform()) {
    // Dark = light icons for a dark background
    void SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {});
  }
}

let started = false;
/** Apply the appearance now and keep it in step with the setting and the phone's dark mode. */
export function initTheme() {
  apply();
  if (started) return;
  started = true;
  watch(() => settings.appearance, apply);
  media()?.addEventListener?.('change', apply);
}
