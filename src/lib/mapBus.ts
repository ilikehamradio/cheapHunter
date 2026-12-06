import { create } from 'zustand';
import type { NavTarget } from './navigation';
import type { Bbox } from './sources';

export type MapMode = 'browse' | 'measure' | 'selectArea';

export type SearchPin = { coord: [number, number]; label: string };

type FlyTarget = { center?: [number, number]; bbox?: Bbox; zoom?: number; selectKey?: string; ts: number };

type MapBus = {
  mode: MapMode;
  flyTarget: FlyTarget | null;
  selectedKey: string | null;
  /** Current map center + bounds, updated as the map moves. */
  center: [number, number];
  bounds: Bbox | null;
  zoom: number;
  /** Bumped whenever stored data changes so the map re-reads SQLite. */
  dataVersion: number;
  scentCone: { origin: 'user' | [number, number] } | null;
  /** Waypoint being navigated to (live line + distance banner on the map). */
  navTarget: NavTarget | null;
  /** Marker dropped where a search result is, so you can see exactly where it landed. */
  searchPin: SearchPin | null;
  setMode: (m: MapMode) => void;
  flyTo: (t: Omit<FlyTarget, 'ts'>) => void;
  select: (key: string | null) => void;
  setView: (center: [number, number], bounds: Bbox, zoom: number) => void;
  bumpData: () => void;
  setScentCone: (c: MapBus['scentCone']) => void;
  setSearchPin: (p: SearchPin | null) => void;
  setNavTarget: (t: NavTarget | null) => void;
};

export const useMapBus = create<MapBus>((set) => ({
  mode: 'browse',
  flyTarget: null,
  selectedKey: null,
  center: [-98.5, 39.5],
  bounds: null,
  zoom: 4,
  dataVersion: 0,
  scentCone: null,
  searchPin: null,
  navTarget: null,
  setMode: (mode) => set({ mode }),
  flyTo: (t) => set({ flyTarget: { ...t, ts: Date.now() }, selectedKey: t.selectKey ?? null }),
  select: (selectedKey) => set({ selectedKey }),
  setView: (center, bounds, zoom) => set({ center, bounds, zoom }),
  bumpData: () => set((s) => ({ dataVersion: s.dataVersion + 1 })),
  setScentCone: (scentCone) => set({ scentCone }),
  setSearchPin: (searchPin) => set({ searchPin }),
  setNavTarget: (navTarget) => set({ navTarget }),
}));
