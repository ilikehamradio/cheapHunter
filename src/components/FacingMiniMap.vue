<script setup lang="ts">
/**
 * A small map zoomed in on the spot, showing its field-of-view cone (and center line) live as the facing or the
 * field of view changes. Same basemap and tiles as the main map (offline tiles first); no other service. Not
 * interactive: it re-centers on the spot. Without WebGL (tests, very old phones) it shows nothing.
 *
 * `movable` (the spot page): a Move button drags the spot by the same offset handle as the main map (MoveHandle):
 * the map holds still while you drag, + and − zoom in past the preview's zoom for finer steps, Done keeps the new
 * place (the page saves it with its own Save), Cancel puts it back.
 */
import type { Map as MlMap, GeoJSONSource } from 'maplibre-gl';
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import { BASEMAPS, buildStyle, sharpZoom } from '../lib/basemaps';
import { coneLength, effectiveFov, facingCone, normalizeFacing, previewConeLength, previewZoom } from '../lib/facing';
import { settings } from '../lib/settings';
import { formatDistance, distanceM } from '../lib/geo';
import { EMPTY_FC, facingLayers } from '../map/layers';
import MoveHandle from './MoveHandle.vue';
import { MOVE_ZOOM } from '../map/moveHandle';
import MdiIcon from './ui/MdiIcon.vue';

const props = defineProps<{ lon: number; lat: number; facing: number | null; fov: number | null; icon: string; color: string; movable?: boolean }>();
const emit = defineEmits<{ move: [c: [number, number]] }>();

const el = ref<HTMLDivElement | null>(null);
const failed = ref(false);
let map: MlMap | null = null;
/** The map, for the move handle (set once it's loaded). */
const mapRef = shallowRef<MlMap | null>(null);
let loaded = false;
const attribution = computed(() => (BASEMAPS.find((b) => b.id === settings.basemap) ?? BASEMAPS[0]).attribution);
const set = computed(() => normalizeFacing(props.facing) !== null);

/** Zoom so the cone reaches about 70 px, capped at the basemap's sharpest zoom so the tiles never blur. */
const zoom = computed(() => previewZoom(coneLength(props.icon), props.lat, sharpZoom(settings.basemap)));

function data(): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: [
      ...facingCone(
        { ...props, fov: effectiveFov(props.icon, props.fov) },
        previewConeLength(coneLength(props.icon), props.lat, zoom.value),
      ),
      { type: 'Feature', properties: { kind: 'spot', color: props.color }, geometry: { type: 'Point', coordinates: [props.lon, props.lat] } },
    ],
  };
}
function draw() {
  if (!map || !loaded) return;
  (map.getSource('mini') as GeoJSONSource | undefined)?.setData(data());
  // while moving, the map holds still under the knob (and keeps the zoom you picked)
  if (!moving.value) map.jumpTo({ center: [props.lon, props.lat], zoom: zoom.value });
}

// ---------- move (the spot page) ----------
/** Where the spot was when Move was tapped; null: not moving. */
const moving = ref<[number, number] | null>(null);
/** The preview zoom is capped at the basemap's sharpest; moving may zoom in to MOVE_ZOOM for finer steps. */
function startMove() {
  moving.value = [props.lon, props.lat];
  // a little closer than the preview for a start, so a pixel isn't several meters
  if (map) map.jumpTo({ center: [props.lon, props.lat], zoom: Math.min(MOVE_ZOOM, Math.max(zoom.value, sharpZoom(settings.basemap)) + 1) });
  setTimeout(() => map?.resize(), 0);
}
function zoomBy(d: number) {
  if (!map) return;
  map.easeTo({ center: [props.lon, props.lat], zoom: Math.max(zoom.value - 1, Math.min(MOVE_ZOOM, map.getZoom() + d)), duration: 250 });
}
function endMove(keep: boolean) {
  const from = moving.value;
  moving.value = null;
  if (!keep && from) emit('move', from);
  setTimeout(() => {
    map?.resize();
    draw();
  }, 0);
}
/** Keep the knob clear of the zoom buttons (right) and Cancel / Done (bottom). */
const room = computed(() => {
  const w = moving.value ? (el.value?.clientWidth ?? 300) : 300;
  return { top: 6, left: 6, right: w - 60, bottom: 300 - 74 };
});
const movedText = computed(() => {
  const f = moving.value;
  if (!f || (f[0] === props.lon && f[1] === props.lat)) return null;
  return `moved ${formatDistance(distanceM(f, [props.lon, props.lat]), settings.units)}`;
});

onMounted(async () => {
  if (typeof WebGLRenderingContext === 'undefined' || !el.value) {
    failed.value = true;
    return;
  }
  try {
    const [maplibregl, { ensureMapRuntime }] = await Promise.all([import('maplibre-gl'), import('../map/setup')]);
    ensureMapRuntime();
    map = new maplibregl.Map({
      container: el.value,
      style: buildStyle(settings.basemap),
      center: [props.lon, props.lat],
      zoom: zoom.value,
      interactive: false,
      attributionControl: false,
    });
    map.on('load', () => {
      map!.addSource('mini', { type: 'geojson', data: EMPTY_FC });
      for (const l of facingLayers('mini', 'mini', true)) map!.addLayer(l);
      map!.addLayer({
        id: 'mini-spot', type: 'circle', source: 'mini', filter: ['==', ['get', 'kind'], 'spot'],
        paint: { 'circle-radius': 5, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 },
      });
      loaded = true;
      mapRef.value = map;
      draw();
    });
  } catch {
    failed.value = true;
  }
});
watch(() => [props.lon, props.lat, props.facing, props.fov, props.icon, props.color], draw);
onUnmounted(() => {
  mapRef.value = null;
  map?.remove();
  map = null;
});
defineExpose({ startMove, endMove, moving });
</script>

<template>
  <div v-if="!failed" class="mini" :class="{ moving: !!moving }" data-test="facing-minimap">
    <div ref="el" class="map" aria-hidden="true" />
    <div v-if="!set && !moving" class="unset">Not set</div>
    <MoveHandle v-if="moving" :map="mapRef" :lng-lat="[lon, lat]" :room="room" :label="movedText" :stem="60" @move="emit('move', $event)" />
    <template v-if="movable">
      <button v-if="!moving" class="mini-btn move" data-test="mini-move" aria-label="Move the spot on the map" @click="startMove">
        <MdiIcon name="cursor-move" :size="18" />Move
      </button>
      <template v-else>
        <div class="zoom">
          <button class="mini-btn round" aria-label="Zoom in" data-test="mini-zoom-in" @click="zoomBy(1)"><MdiIcon name="plus" :size="20" /></button>
          <button class="mini-btn round" aria-label="Zoom out" data-test="mini-zoom-out" @click="zoomBy(-1)"><MdiIcon name="minus" :size="20" /></button>
        </div>
        <div class="move-acts">
          <button class="mini-btn" data-test="mini-move-cancel" @click="endMove(false)">Cancel</button>
          <button class="mini-btn primary" data-test="mini-move-done" @click="endMove(true)"><MdiIcon name="check" :size="18" />Done</button>
        </div>
      </template>
    </template>
    <div class="credit">{{ attribution }}</div>
  </div>
</template>

<style scoped>
.mini {
  position: relative;
  height: 190px;
  border-radius: 10px;
  overflow: hidden;
  background: #e8e4d8;
}
.mini.moving {
  height: 300px;
}
.map {
  position: absolute;
  inset: 0;
}
/* buttons on the mini map: big enough for gloves, readable on any basemap */
.mini-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-height: 44px;
  padding: 0 14px;
  border: 0;
  border-radius: 22px;
  background: var(--ch-card, #fff);
  color: var(--ch-brand-ink);
  font: inherit;
  font-weight: 700;
  font-size: 14px;
  box-shadow: 0 1px 5px rgba(0, 0, 0, 0.4);
  z-index: 3;
}
.mini-btn.primary {
  background: var(--ch-brand);
  color: #fff;
}
.mini-btn.round {
  width: 44px;
  padding: 0;
}
.move {
  position: absolute;
  left: 8px;
  top: 8px;
}
.zoom {
  position: absolute;
  right: 8px;
  top: 8px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  z-index: 3;
}
.move-acts {
  position: absolute;
  left: 8px;
  bottom: 20px;
  display: flex;
  gap: 8px;
  z-index: 3;
}
/* at the right, clear of Move at the left however large the text is */
.unset {
  position: absolute;
  right: 8px;
  top: 14px;
  background: rgba(0, 0, 0, 0.6);
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  padding: 3px 10px;
  border-radius: 12px;
}
.credit {
  position: absolute;
  right: 4px;
  bottom: 3px;
  font-size: 9px;
  color: #333;
  background: rgba(255, 255, 255, 0.7);
  padding: 0 4px;
  border-radius: 3px;
}
</style>
