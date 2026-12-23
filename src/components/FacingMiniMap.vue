<script setup lang="ts">
/**
 * A small map zoomed in on the spot, showing its field-of-view cone (and centre line) live as the facing or the
 * field of view changes. Same basemap and tiles as the main map (offline tiles first); no other service. Not
 * interactive: it re-centres on the spot. Without WebGL (tests, very old phones) it shows nothing.
 */
import type { Map as MlMap, GeoJSONSource } from 'maplibre-gl';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { BASEMAPS, buildStyle, sharpZoom } from '../lib/basemaps';
import { coneLength, effectiveFov, facingCone, normalizeFacing, previewConeLength, previewZoom } from '../lib/facing';
import { settings } from '../lib/settings';
import { EMPTY_FC, facingLayers } from '../map/layers';

const props = defineProps<{ lon: number; lat: number; facing: number | null; fov: number | null; icon: string; color: string }>();

const el = ref<HTMLDivElement | null>(null);
const failed = ref(false);
let map: MlMap | null = null;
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
  map.jumpTo({ center: [props.lon, props.lat], zoom: zoom.value });
}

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
      draw();
    });
  } catch {
    failed.value = true;
  }
});
watch(() => [props.lon, props.lat, props.facing, props.fov, props.icon, props.color], draw);
onUnmounted(() => {
  map?.remove();
  map = null;
});
</script>

<template>
  <div v-if="!failed" class="mini" data-test="facing-minimap">
    <div ref="el" class="map" aria-hidden="true" />
    <div v-if="!set" class="unset">Not set</div>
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
.map {
  position: absolute;
  inset: 0;
}
.unset {
  position: absolute;
  left: 50%;
  top: 14px;
  transform: translateX(-50%);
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
