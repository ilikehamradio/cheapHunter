import { Preferences } from '@capacitor/preferences';
import { reactive, ref, watch } from 'vue';
import type { BasemapId } from './basemaps';
import type { CoordFormat, Units } from './geo';

export type SettingsData = {
  /** Light / dark colors; 'system' follows the phone. */
  appearance: 'system' | 'light' | 'dark';
  basemap: BasemapId;
  showParcels: boolean;
  /** Acreage labels on parcels (old name kept so saved settings carry over). */
  showOwnerLabels: boolean;
  showPublicLand: boolean;
  showWaypoints: boolean;
  showTracks: boolean;
  showShapes: boolean;
  showContacts: boolean;
  parcelOpacity: number;
  units: Units;
  coordFormat: CoordFormat;
  /** Source id -> enabled. Missing = enabled. */
  enabledSources: Record<string, boolean>;
  /** Fetch + store land data for whatever you look at while online. */
  autoCache: boolean;
  /** Minutes before sunrise / after sunset for legal shooting light. */
  shootingOffsetMin: number;
  scentConeLengthM: number;
  /** While navigating: keep north up, or turn the map so the way you face is up. */
  navOrientation: 'north' | 'facing';
  lastCenter: [number, number];
  lastZoom: number;
  /** Map rotation when the app was last used (degrees; 0 = north up). */
  lastBearing: number;
  /**
   * Whether the map followed you when the app was last used, so it starts the same way. ('headingUp' only in settings
   * saved before the map's turning moved to the compass: read as 'follow' plus mapTurns, see migrateSettings.)
   */
  lastFollow: 'off' | 'follow' | 'headingUp';
  /** The compass's choice: false = north up; true = while following you, the map turns with the way you face. */
  mapTurns: boolean;
  /** Version of the disclaimer the user accepted (0 = never). See lib/legal.ts. */
  acceptedDisclaimerVersion: number;
  /** Ask "Start recording your walk?" before the map's Record button starts a track ("Don't ask again" turns it off). */
  askBeforeRecording: boolean;
};

export const DEFAULT_SETTINGS: SettingsData = {
  appearance: 'system',
  basemap: 'topo',
  showParcels: true,
  showOwnerLabels: true,
  showPublicLand: true,
  showWaypoints: true,
  showTracks: true,
  showShapes: true,
  showContacts: true,
  parcelOpacity: 0.15,
  units: 'imperial',
  coordFormat: 'dd',
  enabledSources: {},
  autoCache: true,
  shootingOffsetMin: 30,
  scentConeLengthM: 400,
  navOrientation: 'north',
  lastCenter: [-98.5, 39.5],
  lastZoom: 4,
  lastBearing: 0,
  lastFollow: 'follow',
  mapTurns: false,
  acceptedDisclaimerVersion: 0,
  askBeforeRecording: true,
};

const KEY = 'cheaphunter-settings';

/**
 * Settings saved by an older version, brought up to date. Before mapTurns existed, the My location button cycled
 * heading up, north up and off, and a new install started in heading up. A saved 'headingUp' from then is nearly always
 * that untouched default (the cycle passed through it to reach anything else), so it becomes north-up following;
 * "Turns with me" is one tap on the compass. Settings that already have mapTurns are left alone.
 */
export function migrateSettings(saved: Record<string, unknown>): Partial<SettingsData> {
  const out = { ...saved } as Partial<SettingsData> & Record<string, unknown>;
  if (!('mapTurns' in saved)) {
    if (out.lastFollow === 'headingUp') out.lastFollow = 'follow';
    out.mapTurns = false;
  }
  return out;
}

const CHOICES: Partial<Record<keyof SettingsData, readonly string[]>> = {
  appearance: ['system', 'light', 'dark'],
  basemap: ['topo', 'imagery', 'relief'],
  units: ['imperial', 'metric'],
  coordFormat: ['dd', 'dms', 'mgrs'],
  navOrientation: ['north', 'facing'],
  lastFollow: ['off', 'follow', 'headingUp'],
};
const RANGES: Partial<Record<keyof SettingsData, [number, number]>> = {
  parcelOpacity: [0, 1],
  shootingOffsetMin: [0, 120],
  scentConeLengthM: [1, 10000],
  lastZoom: [0, 24],
  lastBearing: [-360, 360],
  acceptedDisclaimerVersion: [0, 1e6],
};
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Only the saved values this version can use: each the same kind as its default (a number a finite number, a
 * choice one of the choices), so a damaged copy, a hand-edited file or a backup from another version can't leave a
 * setting the screens can't read. Anything else keeps its default.
 */
export function cleanSettings(saved: unknown): Partial<SettingsData> {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(saved as Record<string, unknown>)) {
    if (!(k in DEFAULT_SETTINGS)) continue;
    const key = k as keyof SettingsData;
    const def = DEFAULT_SETTINGS[key];
    if (key === 'lastCenter') {
      if (Array.isArray(v) && v.length === 2 && finite(v[0]) && finite(v[1]) && Math.abs(v[0]) <= 180 && Math.abs(v[1]) <= 90) out[k] = [v[0], v[1]];
    } else if (key === 'enabledSources') {
      if (v && typeof v === 'object' && !Array.isArray(v))
        out[k] = Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, b]) => typeof b === 'boolean'));
    } else if (typeof def === 'number') {
      const r = RANGES[key];
      if (finite(v) && (!r || (v >= r[0] && v <= r[1]))) out[k] = v;
    } else if (typeof def === 'string') {
      if (typeof v === 'string' && (CHOICES[key] ?? [v]).includes(v)) out[k] = v;
    } else if (typeof v === typeof def) out[k] = v;
  }
  return out as Partial<SettingsData>;
}

/** App settings. Reactive; changes are saved automatically once loaded. */
export const settings = reactive<SettingsData>(structuredClone(DEFAULT_SETTINGS));

/** True once saved settings have been read (so the disclaimer gate doesn't flash). */
export const settingsLoaded = ref(false);

export function setSettings(patch: Partial<SettingsData>) {
  Object.assign(settings, patch);
}

let stopSaving: (() => void) | null = null;

export async function loadSettings() {
  stopSaving?.();
  try {
    const { value } = await Preferences.get({ key: KEY });
    Object.assign(settings, structuredClone(DEFAULT_SETTINGS), value ? cleanSettings(migrateSettings(JSON.parse(value))) : {});
  } catch {
    Object.assign(settings, structuredClone(DEFAULT_SETTINGS));
  }
  settingsLoaded.value = true;
  stopSaving = watch(settings, () => saveSettings(), { deep: true });
}

export function saveSettings() {
  return Preferences.set({ key: KEY, value: JSON.stringify(settings) });
}
