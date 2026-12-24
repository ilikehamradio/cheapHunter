/**
 * "Check for new versions" on the paired forecast server (admin access key only): the same setting as the web app's
 * Settings → Status → Updates, off by default. The server does the checking (once a day, to GitHub's releases API);
 * the app only reads what it found and turns the setting on or off. It never contacts GitHub itself.
 *
 *   GET /api/v1/status                    update_check, update_available, latest_version, checked_at, release_url
 *   PUT /api/v1/admin/update-check        {"enabled": true|false} -> the same fields
 *
 * A server too old to have the setting sends none of these fields: the switch and the notice just don't show.
 * Only one thing is saved on the phone: the version whose notice was hidden with its ✕ (like the web banner), so the
 * notice stays hidden until a newer version is out. Offline there is no status, so neither the switch nor the notice shows.
 */
import { adminRequest, type ServerStatus } from './forecastServer';
import { putJson } from './platform/http';
import { Preferences } from '@capacitor/preferences';

export const UPDATE_CHECK_LABEL = 'Check for new versions';
/** The same words as the web app's Updates card (the forecast server's webapp/updates.js). */
export const UPDATE_CHECK_SUB = 'Once a day, the server asks GitHub for the newest version number. Nothing about you is sent.';
const RELEASES = 'https://github.com/ilikehamradio/CheapHunterForecast/releases';
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;

export type UpdateInfo = {
  /** The setting: true or false; null when the server doesn't have it (older servers). */
  enabled: boolean | null;
  /** A newer version than the server's own, found by the last check (only while the setting is on). */
  available: boolean;
  latest: string | null;
  current: string | null;
  checkedAt: string | null;
  /** The release notes on GitHub: only ever this project's own releases page. */
  notesUrl: string;
};

const ver = (v: unknown): string | null => (typeof v === 'string' && VERSION.test(v.trim()) ? v.trim() : null);

/** Only the update fields of a status (or update-check) answer, of the right types. */
export function updateInfo(raw: ServerStatus | Record<string, unknown> | null | undefined): UpdateInfo {
  const r = (raw ?? {}) as Record<string, unknown>;
  const enabled = typeof r.update_check === 'boolean' ? r.update_check : null;
  const latest = enabled ? ver(r.latest_version) : null;
  const current = typeof r.version === 'string' ? r.version.slice(0, 40) : null;
  const notes = typeof r.release_url === 'string' && r.release_url.startsWith(RELEASES + '/') ? r.release_url : RELEASES;
  return {
    enabled,
    available: enabled === true && r.update_available === true && !!latest,
    latest,
    current,
    checkedAt: enabled && typeof r.checked_at === 'string' ? r.checked_at.slice(0, 40) : null,
    notesUrl: notes,
  };
}

/** "Version 0.1.30 is out (you have 0.1.29)": the notice's line, or null when there's nothing newer. */
export function updateLine(u: UpdateInfo): string | null {
  if (!u.available || !u.latest) return null;
  return `Version ${u.latest} is out${u.current ? ` (you have ${u.current})` : ''}`;
}

/** The server's own How-to page, at "Update the server": it needs no key and works without internet. */
export function howToUpdateUrl(serverUrl: string): string {
  return serverUrl.replace(/\/+$/, '') + '/howto#update-the-server';
}

/** Turn the server's check on or off (admin only). Resolves to what the server says now. */
export async function setUpdateCheck(enabled: boolean): Promise<UpdateInfo> {
  const r = await adminRequest('/admin/update-check');
  return updateInfo(await putJson(r.url, { enabled }, { headers: r.headers, timeoutMs: 15000 }));
}

const DISMISSED = 'forecastUpdateDismissed';

/** The version whose notice was hidden with its ✕, or null. */
export async function dismissedUpdate(): Promise<string | null> {
  try {
    return ver((await Preferences.get({ key: DISMISSED })).value);
  } catch {
    return null;
  }
}

/** Hide the notice for this version; a newer one shows it again. */
export async function dismissUpdate(version: string): Promise<void> {
  const v = ver(version);
  if (v) await Preferences.set({ key: DISMISSED, value: v });
}

/** The notice's line, unless its version was hidden. */
export function visibleUpdateLine(u: UpdateInfo, dismissed: string | null): string | null {
  return u.latest && u.latest === dismissed ? null : updateLine(u);
}
