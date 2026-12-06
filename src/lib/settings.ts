import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { BasemapId } from './basemaps';
import type { CoordFormat, Units } from './geo';

export type Settings = {
  basemap: BasemapId;
  showParcels: boolean;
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
  lastCenter: [number, number];
  lastZoom: number;
  /** Version of the disclaimer the user accepted (0 = never). See lib/legal.ts. */
  acceptedDisclaimerVersion: number;
  set: (patch: Partial<Omit<Settings, 'set'>>) => void;
};

export const useSettings = create<Settings>()(
  persist(
    (set) => ({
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
      lastCenter: [-98.5, 39.5],
      lastZoom: 4,
      acceptedDisclaimerVersion: 0,
      set: (patch) => set(patch),
    }),
    { name: 'cheaphunter-settings', storage: createJSONStorage(() => AsyncStorage) },
  ),
);
