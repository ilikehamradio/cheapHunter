/**
 * Light or dark in the server's pages: follow the device (the default), or always one of them. The choice is kept in
 * this browser only (one small word in its local storage, like the older pages' Theme button); nothing is sent.
 */
import { setSettings, settings } from '../lib/settings';
import type { Appearance } from '../lib/theme';

const KEY = 'chf-next-look';
export const LOOKS: { value: Appearance; label: string }[] = [
  { value: 'system', label: 'Same as this device' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];
const known = (v: unknown): v is Appearance => LOOKS.some((l) => l.value === v);

/** The saved choice, applied at start-up (before the theme is set up). Anything else in the slot is ignored. */
export function loadLook(): Appearance {
  let v: unknown = null;
  try {
    v = localStorage.getItem(KEY);
  } catch {
    // private mode: follow the device
  }
  const look = known(v) ? v : 'system';
  if (settings.appearance !== look) setSettings({ appearance: look });
  return look;
}
export function setLook(v: unknown): Appearance {
  const look = known(v) ? v : 'system';
  setSettings({ appearance: look });
  try {
    if (look === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, look);
  } catch {
    // private mode: it lasts until the page is closed
  }
  return look;
}
