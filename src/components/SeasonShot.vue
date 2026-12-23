<script setup lang="ts">
// One visit on the Season log's day: its best photo's thumbnail (when this key may open it), the badge, the time and
// the camera. The thumbnail is fetched only when the card comes near the screen, through the screen's PhotoUrls
// (a few at a time, with the key in a header), and its object URL is revoked when the card goes away.
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { badge, cardTime, PhotoUnavailable, type DayCard, type PhotoUrls } from '../lib/serverPhotos';
import { isConnectionFailure } from '../lib/forecastServer';

const props = defineProps<{ card: DayCard; urls: PhotoUrls; named: boolean; cameras: string; guest: boolean }>();
const emit = defineEmits<{ open: [] }>();

const el = ref<HTMLElement | null>(null);
const src = ref<string | null>(null);
const failed = ref<string | null>(null);
let obs: IntersectionObserver | null = null;
let gone = false;

async function load() {
  if (props.card.photo == null || src.value) return;
  failed.value = null;
  try {
    const u = await props.urls.get(props.card.photo, 'thumb');
    if (gone) props.urls.drop(u);
    else src.value = u;
  } catch (e) {
    if (gone || String((e as Error)?.message) === 'Cancelled') return;
    failed.value = e instanceof PhotoUnavailable || !isConnectionFailure(e) ? 'Photo not available' : 'No connection';
  }
}

onMounted(() => {
  if (props.card.photo == null) return;
  if (typeof IntersectionObserver === 'undefined' || !el.value) return void load();
  obs = new IntersectionObserver(
    (es) => {
      if (es.some((e) => e.isIntersecting)) {
        obs?.disconnect();
        obs = null;
        void load();
      }
    },
    { rootMargin: '400px' },
  );
  obs.observe(el.value);
});
onBeforeUnmount(() => {
  gone = true;
  obs?.disconnect();
  props.urls.drop(src.value);
  src.value = null;
});

defineExpose({ retry: load });
</script>

<template>
  <button
    v-if="card.photo != null"
    ref="el"
    type="button"
    class="shot"
    data-test="shot"
    :aria-label="`${card.name}, ${cardTime(card)}, open the photo`"
    @click="emit('open')"
    @contextmenu="guest && $event.preventDefault()"
  >
    <div class="frame" :class="{ busy: !src && !failed, bad: !!failed }">
      <img v-if="src" :src="src" alt="" draggable="false" />
      <div v-else class="ph">
        <span v-if="!failed" class="spinner" aria-hidden="true" />
        {{ failed ?? 'Loading…' }}
      </div>
      <em class="badge" :class="{ ok: card.checked }">{{ badge(card) }}</em>
    </div>
    <span class="cap"><b v-if="named">{{ card.name }} · </b>{{ cardTime(card) }}<br /><small>{{ cameras }}</small></span>
  </button>
  <div v-else class="shot nophoto" data-test="shot-text">
    <em class="badge" :class="{ ok: card.checked }">{{ badge(card) }}</em>
    <span class="cap"><b v-if="named">{{ card.name }} · </b>{{ cardTime(card) }}<br /><small>{{ cameras }}</small></span>
  </div>
</template>

<style scoped>
.shot {
  position: relative;
  display: block;
  width: 100%;
  padding: 0;
  text-align: left;
  font: inherit;
  color: var(--ch-ink);
  background: var(--ch-card);
  border: 1px solid var(--ch-line);
  border-radius: 10px;
  overflow: hidden;
  -webkit-touch-callout: none;
  user-select: none;
}
.frame {
  position: relative;
  aspect-ratio: 1;
  background: var(--ch-soft);
}
.frame img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.ph {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  font-size: 12px;
  color: var(--ch-sub);
}
.bad .ph {
  color: var(--ch-sub);
}
.spinner {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 2px solid currentColor;
  border-right-color: transparent;
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
.badge {
  position: absolute;
  top: 6px;
  left: 6px;
  font-style: normal;
  font-size: 11px;
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.72);
  color: #fff;
}
.badge.ok {
  background: rgba(0, 108, 16, 0.85);
}
.cap {
  display: block;
  padding: 6px 8px 8px;
  font-size: 12.5px;
  line-height: 1.35;
}
.cap b {
  font-weight: 600;
}
.cap small {
  color: var(--ch-sub);
  font-size: 11.5px;
}
.nophoto {
  padding-top: 30px;
}
</style>
