/**
 * Automatic backups (Android): the same backup file as "Back up my data", written over one file
 * the user chose (phone storage or any storage app in the file picker), only when something they
 * made changed. Checking costs one tiny query: the database counts changes (db.ts
 * installChangeCounter), and settings are compared as text. No change, no work.
 *
 * Checked a few seconds after start-up, when the app comes back to the screen, when it's left
 * (going to the background) and every few minutes while open. Your data only changes while the app
 * runs, so nothing is missed between those.
 *
 * Its state is kept apart from the app settings so it never ends up inside a backup (the file
 * permission only works on this phone). With encryption, the PBKDF2 key (not the password) is
 * kept in app-private storage so backups can run on their own.
 *
 * The backup code itself (zip, encryption) loads only when a backup is made, not at start-up.
 */
import { App } from '@capacitor/app';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { reactive } from 'vue';
import type { SavedBackupKey } from './backup';
import { userDataRev } from './db';
import { deleteFile, fullUri } from './platform/files';
import { openSystemScreen } from './platform/systemScreen';
import { settings } from './settings';

type BackupTargetPlugin = {
  pick(o: { name: string; mime: string }): Promise<{ uri: string; name: string; persistent: boolean }>;
  write(o: { uri: string; path: string }): Promise<{ bytes: number }>;
  check(o: { uri: string }): Promise<{ ok: boolean }>;
  release(o: { uri: string }): Promise<void>;
};
/** App-local plugin: android/.../BackupTargetPlugin.java */
const BackupTarget = registerPlugin<BackupTargetPlugin>('BackupTarget');

export const autoBackupSupported = () => Capacitor.getPlatform() === 'android';

export type AutoBackupState = {
  enabled: boolean;
  uri: string | null;
  fileName: string | null;
  key: SavedBackupKey | null;
  /** Change count / settings text the last backup was made at. */
  rev: number | null;
  settingsSig: string | null;
  lastAt: number | null;
  lastBytes: number | null;
  lastError: string | null;
};
const DEFAULT: AutoBackupState = {
  enabled: false, uri: null, fileName: null, key: null, rev: null, settingsSig: null, lastAt: null, lastBytes: null, lastError: null,
};
const PREF = 'cheaphunter-autobackup';

export const autoBackup = reactive<AutoBackupState & { running: boolean }>({ ...DEFAULT, running: false });

async function save() {
  const { running: _r, ...state } = autoBackup;
  await Preferences.set({ key: PREF, value: JSON.stringify(state) });
}

/** Settings that a backup carries, as text (where the map was left changes constantly: not counted). */
function settingsSig() {
  const { lastCenter: _a, lastZoom: _b, lastBearing: _c, lastFollow: _d, acceptedDisclaimerVersion: _e, ...kept } = settings;
  return JSON.stringify(kept);
}

const canceled = (e: any) => /cancel/i.test(String(e?.message ?? e));

/**
 * Let the user create / pick the backup file. Returns false if they backed out.
 * The name suggests what's in it (.chbk when encrypted).
 */
export async function chooseBackupFile(encrypted = !!autoBackup.key): Promise<boolean> {
  let r;
  try {
    r = await openSystemScreen(
      'backup-file',
      () =>
        BackupTarget.pick({
          name: `cheap-hunter-auto-backup.${encrypted ? 'chbk' : 'zip'}`,
          mime: encrypted ? 'application/octet-stream' : 'application/zip',
        }),
      { label: 'Opening your files…' },
    );
  } catch (e) {
    if (canceled(e)) return false;
    throw e;
  }
  if (!r.persistent) {
    await BackupTarget.release({ uri: r.uri }).catch(() => {});
    throw new Error("That storage app doesn't let other apps keep writing to a file. Choose another place (phone storage always works).");
  }
  if (autoBackup.uri && autoBackup.uri !== r.uri) await BackupTarget.release({ uri: autoBackup.uri }).catch(() => {});
  Object.assign(autoBackup, { uri: r.uri, fileName: r.name, rev: null, settingsSig: null, lastError: null });
  await save();
  return true;
}

export async function setAutoBackupEnabled(on: boolean) {
  autoBackup.enabled = on;
  await save();
  if (on) void runAutoBackup();
}

/** Turn encryption on (with a password) or off (null). The next backup is made right away. */
export async function setAutoBackupPassword(password: string | null) {
  autoBackup.key = password ? await (await import('./backup')).makeSavedKey(password) : null;
  autoBackup.rev = null;
  await save();
}

/** Stop and forget the file. */
export async function forgetBackupFile() {
  if (autoBackup.uri) await BackupTarget.release({ uri: autoBackup.uri }).catch(() => {});
  Object.assign(autoBackup, { ...DEFAULT });
  await save();
}

/**
 * Back up if something changed since the last backup (or always, with force).
 * Returns what happened; errors are kept in autoBackup.lastError for the settings screen.
 */
export async function runAutoBackup(force = false): Promise<'done' | 'unchanged' | 'off' | 'busy' | 'failed'> {
  if (!autoBackupSupported() || !autoBackup.enabled || !autoBackup.uri) return 'off';
  if (autoBackup.running) return 'busy';
  autoBackup.running = true;
  let path: string | null = null;
  try {
    // read before building: a change made during the backup triggers another one
    const rev = await userDataRev();
    const sig = settingsSig();
    if (!force && rev === autoBackup.rev && sig === autoBackup.settingsSig) return 'unchanged';
    const { writeBackupFile } = await import('./backup');
    const file = await writeBackupFile(autoBackup.key ?? '');
    path = file.path;
    const { bytes } = await BackupTarget.write({ uri: autoBackup.uri, path: await fullUri(path) });
    Object.assign(autoBackup, { rev, settingsSig: sig, lastAt: Date.now(), lastBytes: bytes, lastError: null });
    return 'done';
  } catch (e: any) {
    autoBackup.lastError = String(e?.message ?? e);
    return 'failed';
  } finally {
    if (path) await deleteFile(path).catch(() => {});
    autoBackup.running = false;
    await save().catch(() => {});
  }
}

let started = false;
/** Load the state and start checking. Call once at start-up. */
export async function initAutoBackup() {
  if (started || !autoBackupSupported()) return;
  started = true;
  try {
    const { value } = await Preferences.get({ key: PREF });
    Object.assign(autoBackup, { ...DEFAULT, ...(value ? JSON.parse(value) : {}), running: false });
  } catch {
    /* start fresh */
  }
  const check = () => void runAutoBackup();
  setTimeout(check, 10e3);
  setInterval(() => document.visibilityState === 'visible' && check(), 5 * 60e3);
  void App.addListener('pause', check);
  void App.addListener('resume', check);
}
