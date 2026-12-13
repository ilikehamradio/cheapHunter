import { reactive } from 'vue';
import type { NavTarget } from './navigation';
import type { Bbox } from './sources';

export type MapMode = 'browse' | 'measure' | 'selectArea';

export type SearchPin = { coord: [number, number]; label: string };

export type FlyTarget = { center?: [number, number]; bbox?: Bbox; zoom?: number; selectKey?: string; ts: number };

type MapBusState = {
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
};

const initial = (): MapBusState => ({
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
});

/** Shared map state: lets other pages move the map, select land, start navigation, etc. */
export const mapBus = reactive({
  ...initial(),
  setMode(mode: MapMode) {
    mapBus.mode = mode;
  },
  flyTo(t: Omit<FlyTarget, 'ts'>) {
    mapBus.flyTarget = { ...t, ts: Date.now() };
    mapBus.selectedKey = t.selectKey ?? null;
  },
  select(key: string | null) {
    mapBus.selectedKey = key;
  },
  setView(center: [number, number], bounds: Bbox, zoom: number) {
    mapBus.center = center;
    mapBus.bounds = bounds;
    mapBus.zoom = zoom;
  },
  bumpData() {
    mapBus.dataVersion++;
  },
  setScentCone(c: MapBusState['scentCone']) {
    mapBus.scentCone = c;
  },
  setSearchPin(p: SearchPin | null) {
    mapBus.searchPin = p;
  },
  setNavTarget(t: NavTarget | null) {
    mapBus.navTarget = t;
  },
  /** Back to defaults (tests). */
  reset() {
    Object.assign(mapBus, initial());
  },
});
