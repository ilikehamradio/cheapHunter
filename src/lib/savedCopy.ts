/**
 * Wording and timing for a forecast shown from the copy saved on the phone (no signal, or the server is down).
 * Shared by the trail-cam forecast and Hunt Conditions so both say the same thing in plain words.
 */

/** A saved forecast older than this gets a clear "may have changed" warning. */
export const OLD_AFTER_MS = 12 * 3600e3;

/** "5:42 AM Tue", with the date once it's more than about a week old. */
export function savedAtLabel(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const day = d.toLocaleDateString([], now - ms > 6 * 86400e3 ? { weekday: 'short', month: 'short', day: 'numeric' } : { weekday: 'short' });
  return `${time} ${day}`;
}

/** "just now", "25 minutes ago", "3 hours ago", "2 days ago". */
export function ageLabel(ms: number, now = Date.now()): string {
  const min = Math.max(0, Math.round((now - ms) / 60e3));
  if (min < 2) return 'just now';
  if (min < 60) return `${min} minutes ago`;
  const h = Math.round(min / 60);
  if (h < 36) return h === 1 ? '1 hour ago' : `${h} hours ago`;
  const days = Math.round(h / 24);
  return `${days} days ago`;
}

export const isOld = (ms: number, now = Date.now()) => now - ms > OLD_AFTER_MS;

export type SavedCopyNotice = { headline: string; detail: string; old: string | null };

/**
 * The banner over a saved copy.
 * - what: 'server' (your own forecast server) or 'weather' (the public weather service).
 * - serverTrouble: the server answered with an error (rather than not answering at all).
 */
export function savedCopyNotice(fetched: number, what: 'server' | 'weather', opts: { serverTrouble?: boolean; now?: number } = {}): SavedCopyNotice {
  const now = opts.now ?? Date.now();
  const lead = opts.serverTrouble ? 'Your server had a problem' : 'Offline';
  return {
    headline: `${lead}: showing the forecast saved at ${savedAtLabel(fetched, now)} (${ageLabel(fetched, now)}).`,
    detail:
      what === 'server'
        ? "It won't update until you have signal or your server is back. Cheap Hunter keeps trying."
        : "It won't update until you have signal. Cheap Hunter keeps trying.",
    old: isOld(fetched, now) ? "It's more than 12 hours old, so things may have changed. Hours that have passed are greyed out or hidden." : null,
  };
}
