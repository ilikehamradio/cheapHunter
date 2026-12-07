import { ref, shallowRef, watch, type Ref } from 'vue';
import { ensureNavGrid, hasCoverage, lineProfile, terrainStats, type Profile, type TerrainStats } from '../lib/elevation';
import { distanceM } from '../lib/geo';
import type { NavTarget } from '../lib/navigation';

export type TerrainStatus = 'loading' | 'ready' | 'unavailable';

/**
 * Terrain between you and the navigation target: an elevation profile of the straight line,
 * recomputed as you move (from grids on the phone; fetched once when there's signal).
 */
export function useNavTerrain(me: Ref<[number, number] | null>, target: Ref<NavTarget | null>) {
  const profile = shallowRef<Profile | null>(null);
  const stats = shallowRef<TerrainStats | null>(null);
  const status = ref<TerrainStatus>('loading');
  let lastAt: [number, number] | null = null;
  let lastFetchTry = 0;
  let seq = 0;

  async function update(force = false) {
    const a = me.value;
    const t = target.value;
    if (!a || !t) return;
    if (!force && lastAt && distanceM(lastAt, a) < 15) return; // GPS jitter: keep the last profile
    const s = ++seq;
    lastAt = a;
    let covered = await hasCoverage(a, t.coord);
    // wandered off the stored grid (or never had one): try the network, at most once a minute
    if (!covered && Date.now() - lastFetchTry > 60_000) {
      lastFetchTry = Date.now();
      covered = await ensureNavGrid(a, t.coord);
    }
    const p = await lineProfile(a, t.coord);
    if (s !== seq) return;
    profile.value = p;
    stats.value = terrainStats(p);
    status.value = stats.value ? 'ready' : 'unavailable';
  }

  watch(
    () => target.value?.id + ':' + target.value?.coord.join(','),
    () => {
      profile.value = null;
      stats.value = null;
      status.value = 'loading';
      lastAt = null;
      lastFetchTry = 0;
      void update(true);
    },
    { immediate: true },
  );
  watch(me, () => void update());

  return { profile, stats, status };
}
