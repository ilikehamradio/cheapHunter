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
  /** Locate-button mode when the app was last used, so it starts the same way. */
  lastFollow: 'off' | 'follow' | 'headingUp';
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
  lastFollow: 'headingUp',
  acceptedDisclaimerVersion: 0,
  askBeforeRecording: true,
};

const KEY = 'cheaphunter-settings';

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
    Object.assign(settings, structuredClone(DEFAULT_SETTINGS), value ? JSON.parse(value) : {});
  } catch {
    Object.assign(settings, structuredClone(DEFAULT_SETTINGS));
  }
  settingsLoaded.value = true;
  stopSaving = watch(settings, () => saveSettings(), { deep: true });
}

export function saveSettings() {
  return Preferences.set({ key: KEY, value: JSON.stringify(settings) });
}
