<script setup lang="ts">
/**
 * "Link to forecast camera": the cameras on your server by name, only those this key can see (the server's own
 * camera list for the key). With the admin access key, each camera's distance from the spot when the server has its
 * location, nearest first. A camera already linked to another spot says so (it can still be picked).
 */
import { computed, ref } from 'vue';
import { useDialogFocus } from '../composables/dialogFocus';
import { facingLabel } from '../lib/facing';
import { formatDistance } from '../lib/geo';
import type { Waypoint } from '../lib/markups';
import { settings } from '../lib/settings';
import { cameraDistance, camerasWithPlace } from '../lib/spotLink';
import type { ServerProperty } from '../lib/forecastServer';
import MdiIcon from './ui/MdiIcon.vue';
import UiRow from './ui/UiRow.vue';

const props = defineProps<{
  spot: Pick<Waypoint, 'lat' | 'lon'>;
  properties: ServerProperty[] | null;
  linked: Set<string>;
  loading?: boolean;
  error?: string | null;
}>();
const emit = defineEmits<{ pick: [camera: string]; close: [] }>();

// a modal sheet: the keyboard starts in it and stays there, Esc closes it, the focus goes back to Link to forecast camera
const sheet = ref<HTMLElement | null>(null);
useDialogFocus(sheet, { trap: true, onEscape: () => emit('close') });

const groups = computed(() => {
  const cams = camerasWithPlace(props.properties).map((c) => ({ ...c, meters: cameraDistance(props.spot, c) }));
  const many = (props.properties?.length ?? 0) > 1;
  return (props.properties ?? [])
    .map((p) => ({
      id: p.property_id,
      name: many ? p.name : '',
      cams: cams
        .filter((c) => c.property_id === p.property_id)
        .sort((a, b) => (a.meters ?? Infinity) - (b.meters ?? Infinity) || a.name.localeCompare(b.name)),
    }))
    .filter((g) => g.cams.length);
});
const sub = (c: { camera: string; meters: number | null; facing?: number | null }) =>
  [
    c.meters !== null ? `${formatDistance(c.meters, settings.units)} from this spot` : '',
    c.facing != null ? `faces ${facingLabel(c.facing)}` : '',
    props.linked.has(c.camera) ? 'Linked to another spot' : '',
  ]
    .filter(Boolean)
    .join(' · ') || undefined;
</script>

<template>
  <div class="sheet-bg" role="dialog" aria-modal="true" aria-labelledby="camlink-h" data-test="camlink-picker" @click.self="emit('close')">
    <div ref="sheet" class="sheet" data-toast-anchor>
      <div class="top">
        <h2 id="camlink-h">Link to forecast camera</h2>
        <button class="x" aria-label="Close" @click="emit('close')"><MdiIcon name="close" :size="22" /></button>
      </div>
      <p class="muted intro">Cameras on your forecast server that this key can see. The link stays on this phone and is never shared with the spot.</p>
      <div v-if="loading && !groups.length" class="muted pad">Loading cameras…</div>
      <div v-else-if="error && !groups.length" class="err pad">{{ error }}</div>
      <div v-else-if="!groups.length" class="muted pad" data-test="camlink-picker-empty">
        {{ properties === null ? 'This server doesn’t list its cameras. Update the server to link spots to cameras.' : 'No cameras on the server yet.' }}
      </div>
      <div v-for="g in groups" :key="g.id" class="group">
        <div v-if="g.name" class="gname">{{ g.name }}</div>
        <div class="card">
          <UiRow v-for="c in g.cams" :key="c.camera" icon="cctv" :label="c.name" :sub="sub(c)" :data-test="`camlink-pick-${c.camera}`" @click="emit('pick', c.camera)" />
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.sheet-bg {
  position: fixed;
  inset: 0;
  z-index: 900;
  background: rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: flex-end;
}
.sheet {
  width: 100%;
  max-height: 80vh;
  overflow-y: auto;
  background: var(--ch-bg);
  border-radius: 16px 16px 0 0;
  padding: 8px 0 calc(env(safe-area-inset-bottom) + 16px);
}
.top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 16px 0;
}
h2 {
  margin: 0;
  font-size: 18px;
}
.x {
  border: 0;
  background: none;
  padding: 6px;
  color: var(--ch-ink);
}
.intro {
  margin: 4px 16px 10px;
  font-size: 13px;
  line-height: 1.4;
}
.pad {
  padding: 12px 16px;
}
.err {
  color: var(--ch-danger);
}
.group {
  margin: 0 16px 12px;
}
.gname {
  font-size: 12px;
  font-weight: 700;
  text-transform: uppercase;
  color: var(--ch-sub);
  margin: 0 0 4px 4px;
}
.card {
  background: var(--ch-card);
  border-radius: 12px;
  overflow: hidden;
}
</style>
