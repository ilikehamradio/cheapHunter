/**
 * Settings › Sharing & access and Backup & restore in the server shell: the server's address, the admin access key
 * (asked for only when the owner taps Show, kept in memory only, gone when the screen is left), a new access key,
 * making a backup and restoring one. Only the server shell uses this.
 *
 * Secrets: the access key and backup passwords are never logged, stored in the browser or put in an address.
 */
import { HttpError, getJson, postJson, putJson } from '../lib/platform/http';
import { authHeaders, COOKIE_SESSION, SHELL_HEADER } from '../lib/chf/transport';

export const ACCESS_ROUTES = [
  'GET /web/api/pairing',
  'POST /web/api/pairing/rotate',
  'GET /web/api/admin/settings',
  'PUT /web/api/admin/settings',
  'POST /web/api/admin/backup',
  'GET /api/v1/admin/audit-export',
  'POST /web/api/admin/restore',
] as const;

const obj = (v: unknown): Record<string, any> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, any>) : {});
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

// ---------------------------------------------------------------- the server's address

export type Address = { url: string; warning: string };

export function normalizeAddress(raw: unknown): Address {
  const r = obj(raw);
  return { url: text(obj(r.values).public_url), warning: addressWords(obj(r.warnings).public_url).text };
}

/** What was typed as the address: the cleaned address ('' clears it), or the problem in plain words. */
export function checkAddress(v: string): { url: string } | { problem: string } {
  const t = String(v ?? '').trim().replace(/(?<=[^/:])\/+$/, '');
  if (!t) return { url: '' };
  if (t.length > 300) return { problem: 'That address is too long.' };
  if (/\s/.test(t)) return { problem: 'An address has no spaces. It looks like https://forecast.example.com.' };
  const full = /^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`;
  if (!/^https?:\/\//i.test(full)) return { problem: 'The address must start with https:// (or http://).' };
  try {
    const u = new URL(full);
    if (!u.hostname || u.username || u.password) return { problem: 'That isn’t an address a phone can open. It looks like https://forecast.example.com.' };
  } catch {
    return { problem: 'That isn’t an address a phone can open. It looks like https://forecast.example.com.' };
  }
  return { url: full };
}

// ---------------------------------------------------------------- the admin access key

/** The key as the server gave it when the owner asked to see it, or why it isn't shown. */
export type KeyAnswer = { key: string } | { hidden: string };

export const KEY_DEVICE = 'This device is signed in with its own key, so your admin access key isn’t shown here. Open this page where you signed in with the access key itself.';

export function normalizeKey(raw: unknown): KeyAnswer {
  const r = obj(raw), key = text(r.token);
  if (key && key.length <= 300 && !/\s/.test(key)) return { key };
  if (r.device === true || r.in_app === true) return { hidden: KEY_DEVICE };
  return { hidden: 'The server didn’t send the key. Try again in a minute.' };
}

// ---------------------------------------------------------------- backup and restore

export const MIN_PASSWORD = 8;
export const MAX_BACKUP_BYTES = 2 * 1024 ** 3;

/** The two password boxes of "Protect with a password": '' when fine, else what to fix. */
export function passwordProblem(on: boolean, a: string, b: string): string {
  if (!on) return '';
  if (a.length < MIN_PASSWORD) return `Use a password of at least ${MIN_PASSWORD} characters, or turn the password off.`;
  if (a.length > 1024) return 'That password is too long.';
  if (a !== b) return 'The two passwords don’t match.';
  return '';
}

/** The file picked to restore: '' when it can be sent, else what's wrong. */
export function fileProblem(f: { size: number } | null | undefined): string {
  if (!f) return 'Choose the backup file first.';
  if (!(f.size > 0)) return 'That file is empty. Choose the backup file.';
  if (f.size > MAX_BACKUP_BYTES) return 'That file is too large to be a backup of this server (over 2 GB).';
  return '';
}

/** A safe file name from the server's Content-Disposition, or a plain default. */
export function backupName(disposition: string | null | undefined, protectedByPassword: boolean): string {
  const m = /filename="?([A-Za-z0-9][A-Za-z0-9._-]{0,120})"?/.exec(disposition ?? '');
  return m ? m[1] : `cheaphunter-forecast-backup${protectedByPassword ? '.enc' : '.tar.gz'}`;
}

/** UTF-8 text as base64 (the restore's X-Backup-Password header: never in the address). */
export function b64(s: string): string {
  let bin = '';
  for (const b of new TextEncoder().encode(s)) bin += String.fromCharCode(b);
  return btoa(bin);
}

export type Restored = {
  restarting: boolean;
  /** Which run of the server took the backup ('' from an older one): another one answers after the restart. */
  run: string;
  /** Whether the backup has another access key than this server's (then this browser is signed out); null: an older server didn't say. */
  keyChanges: boolean | null;
};

export const RESTORE_KEY = 'Sign in with the admin access key of the server the backup came from: the one you saved when you set it up.';

/**
 * After a restore: true once the server has gone away and answers again, or answers as another run than `run` (the one
 * that took the backup; an older server doesn't say), or still answers after 30 seconds (a restart
 * too quick to see), false when it hasn't come back in 3 minutes.
 */
export async function serverBack(
  run = '',
  alive: () => Promise<boolean | string> = async () => {
    try {
      const r = await fetch('/api/v1/health', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
      return r.ok && (text(obj(await r.json().catch(() => null)).run) || true);
    } catch {
      return false;
    }
  },
  wait: (ms: number) => Promise<unknown> = (ms) => new Promise((r) => setTimeout(r, ms)),
  now: () => number = Date.now,
): Promise<boolean> {
  const from = now();
  let down = false;
  while (now() - from < 180000) {
    await wait(1500);
    const up = await alive();
    if (!up) down = true;
    else if (down || (run && typeof up === 'string' && up !== run) || now() - from > 30000) return true;
  }
  return false;
}

/** Open these pages afresh: they start at the forecast when this browser is still signed in, else at sign-in, which shows `say`. */
export const reopen = {
  go(say = '') {
    try {
      if (say) sessionStorage.setItem('chf-next-msg', say);
    } catch {
      // private mode: sign-in opens without the note
    }
    location.assign(import.meta.env.BASE_URL);
  },
};

/** Why a restore was refused, in plain words (a password asked for, a wrong one, or the server's own reason). */
export function restoreProblem(status: number, body: unknown): string {
  const b = obj(body);
  if (b.password === 'needed') return 'This backup is protected with a password. Type it under “Backup password” and press Restore again.';
  if (b.password === 'wrong') return 'That password isn’t right for this backup. Check it (capital letters matter) and try again.';
  if (status === 401) return 'You were signed out. Sign in again, then try once more.';
  if (status === 413) return 'That file is too large to be a backup of this server.';
  const d = text(b.detail);
  return `Couldn’t restore${d ? `: ${d.replace(/\.$/, '')}` : ` (the server said HTTP ${status})`}. Nothing on this server was changed.`;
}

// ---------------------------------------------------------------- the calls

type Fetch = typeof fetch;

export function createAccessClient(base: string, http = { getJson, postJson, putJson }, doFetch: Fetch = (...a) => fetch(...a)) {
  const at = (path: string) => base.replace(/\/+$/, '') + '/web/api' + path;
  const opts = (timeoutMs = 30000) => ({ headers: authHeaders(COOKIE_SESSION), timeoutMs });
  return {
    async address(): Promise<Address> {
      return normalizeAddress(await http.getJson(at('/admin/settings'), opts()));
    },
    async saveAddress(url: string): Promise<Address> {
      return normalizeAddress(await http.putJson(at('/admin/settings'), { public_url: url }, opts()));
    },
    /** Only when the owner taps Show. */
    async showKey(): Promise<KeyAnswer> {
      return normalizeKey(await http.getJson(at('/pairing'), opts()));
    },
    /** A new access key: the server signs this browser in with it by itself (its cookie); the old one stops working. */
    async newKey(): Promise<void> {
      await http.postJson(at('/pairing/rotate'), {}, opts());
    },
    /** Make a backup and hand back the file (the password goes in the request body, used for this file only). */
    async backup(password: string): Promise<{ blob: Blob; name: string }> {
      const r = await doFetch(at('/admin/backup'), {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', [SHELL_HEADER]: '1' },
        body: JSON.stringify({ password }),
      });
      if (!r.ok) {
        let d: unknown;
        try {
          d = await r.json();
        } catch {
          // no JSON body
        }
        throw new HttpError(r.status, text(obj(d).detail) || undefined);
      }
      const blob = await r.blob();
      if (!blob.size) throw new Error('The server sent an empty file. Try again.');
      return { blob, name: backupName(r.headers.get('content-disposition'), !!password) };
    },
    /** The history as a SQLite file with nothing private in it (GET /api/v1/admin/audit-export). */
    async history(): Promise<{ blob: Blob; name: string }> {
      const r = await doFetch(base.replace(/\/+$/, '') + '/api/v1/admin/audit-export', { credentials: 'same-origin', headers: { [SHELL_HEADER]: '1' } });
      if (!r.ok) throw new HttpError(r.status, 'The server couldn’t make the file.');
      return { blob: await r.blob(), name: /filename="?([\w.-]+)"?/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? 'forecast-history.db' };
    },
    /** Upload a backup to replace everything on this server. Throws a plain sentence when it is refused. */
    async restore(file: Blob, password: string): Promise<Restored> {
      let r: Response;
      try {
        r = await doFetch(at('/admin/restore'), {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/octet-stream', 'X-Restore-Confirm': 'replace-everything', 'X-Backup-Password': b64(password), [SHELL_HEADER]: '1' },
          body: file,
        });
      } catch {
        throw new Error('Couldn’t reach the server. Nothing was changed. Check it’s running, then try again.');
      }
      let body: unknown;
      try {
        body = await r.json();
      } catch {
        body = null;
      }
      if (!r.ok || obj(body).ok !== true) throw new Error(restoreProblem(r.status, body));
      const b = obj(body);
      return { restarting: b.restarting === true, run: text(b.run), keyChanges: typeof b.token_changes === 'boolean' ? b.token_changes : null };
    },
  };
}

/** The server's note about its address, in plain words. `bad`: a phone can't use it, or it isn't safe to. */
export function addressWords(raw: unknown): { text: string; bad: boolean } {
  const s = typeof raw === 'string' ? raw.slice(0, 600) : '';
  if (!s) return { text: '', bad: false };
  const own = /^PUBLIC_URL is this server's own name \((.*?)\)/.exec(s);
  if (own) {
    const like = /reach it on, like (.*?)\.$/.exec(s)?.[1];
    return { bad: true, text: `Your phone can’t reach this address: ${own[1]} only works on the computer running the server. Use the address other devices on your home network reach it on.${like ? ` Try ${like}.` : ''}` };
  }
  if (/^PUBLIC_URL is plain http:\/\/ on your home network/.test(s)) return { bad: false, text: 'This address starts with http://, so the connection isn’t encrypted. Fine at home; for use away from home, set up https (the How to pages show how).' };
  if (/^PUBLIC_URL is plain http:\/\//.test(s)) return { bad: true, text: 'This address starts with http:// and isn’t on your home network, so the connection isn’t encrypted: anyone along the way could read your access key and take control of this server. Set up https before you use it.' };
  if (/^PUBLIC_URL is not set/.test(s)) return { bad: true, text: 'Your server’s address isn’t set yet.' };
  if (/^PUBLIC_URL must be/.test(s)) return { bad: true, text: 'That isn’t a web address. It should start with https:// (or http://), like https://forecast.example.com.' };
  return { bad: /internet/.test(s), text: s.replace(/^PUBLIC_URL\b/, 'The address').replace(/\bPUBLIC_URL\b/g, 'the address').replace(/;? see docs\/\S+$/, '.') };
}
