<script setup lang="ts">
// One visit on the Season log's day: its best photo's thumbnail (when this key may open it), the badge, the time and
// the camera. The thumbnail is fetched only when the card comes near the screen, through the screen's PhotoUrls
// (a few at a time, with the key in a header), and its object URL is revoked when the card goes away.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { badge, cardTime, PhotoUnavailable, sureNote, type DayCard, type PhotoUrls } from '../lib/serverPhotos';
import { isConnectionFailure } from '../lib/forecastServer';

// fixable: the owner's "Wrong animal?" under the card (the page opens the picker under it); fixing: that picker is open;
// saving: a fix of this card is on its way to the server (a small spinner on the badge, nothing else changes). A card
// with no photo (the web build, or a visit the server has no photo for) gets no "Wrong animal?": there's nothing to
// judge the animal from (the server's web page has the same rule).
const props = defineProps<{
  card: DayCard;
  urls: PhotoUrls;
  named: boolean;
  cameras: string;
  guest: boolean;
  fixable?: boolean;
  fixing?: boolean;
  saving?: boolean;
  /** The last fix wasn't saved: what and why, with Try again. */
  failed?: string;
}>();
const emit = defineEmits<{ open: []; fix: []; retry: [] }>();

// what a screen reader says, in the order the card shows it (badge, animal · time, cameras), so its words match what's
// on screen (voice control: "tap Probably turkey"); the animal comes last when the card doesn't show it
const shotLabel = computed(() => {
  const c = props.card;
  const sure = c.checked ? '' : sureNote(c);
  return [badge(c), props.named ? `${c.name} · ${cardTime(c)}` : cardTime(c), props.cameras, props.named ? '' : c.name, sure ? `(${sure})` : '', (c.photos ?? 1) > 1 ? `open its ${c.photos} photos` : 'open the photo']
    .filter(Boolean)
    .join(', ');
});

const el = ref<HTMLElement | null>(null);
const src = ref<string | null>(null);
const noPhoto = ref<string | null>(null);
let obs: IntersectionObserver | null = null;
let gone = false;

async function load() {
  if (props.card.photo == null || src.value) return;
  noPhoto.value = null;
  try {
    const u = await props.urls.get(props.card.photo, 'thumb');
    if (gone) props.urls.drop(u);
    else src.value = u;
  } catch (e) {
    if (gone || String((e as Error)?.message) === 'Canceled') return;
    noPhoto.value = e instanceof PhotoUnavailable || !isConnectionFailure(e) ? 'Photo not available' : 'No connection';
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

// a fixed visit stays the same card; if the server picks another best photo for it, that one is shown
watch(
  () => props.card.photo,
  (id, was) => {
    if (id === was || gone) return;
    props.urls.drop(src.value);
    src.value = null;
    if (id != null) void load();
  },
);

defineExpose({ retry: load });
</script>

<template>
  <div class="cardbox" :class="{ fixing }">
  <button
    v-if="card.photo != null"
    ref="el"
    type="button"
    class="shot"
    data-test="shot"
    :aria-label="shotLabel"
    @click="emit('open')"
    @contextmenu="guest && $event.preventDefault()"
  >
    <div class="frame" :class="{ busy: !src && !noPhoto, bad: !!noPhoto }">
      <img v-if="src" :src="src" alt="" draggable="false" />
      <div v-else class="ph">
        <span v-if="!noPhoto" class="spinner" aria-hidden="true" />
        {{ noPhoto ?? 'Loading…' }}
      </div>
      <em class="badge" :class="{ ok: card.checked }" :title="sureNote(card) || undefined" data-test="badge"><span v-if="saving" class="spinner mini" role="status" aria-label="Saving the fix" data-test="fix-saving" />{{ badge(card) }}</em>
      <em v-if="(card.photos ?? 1) > 1" class="many" data-test="shot-photos">{{ card.photos!.toLocaleString() }} photos</em>
    </div>
    <span class="cap"><b v-if="named">{{ card.name }} · </b>{{ cardTime(card) }}<br /><small>{{ cameras }}</small></span>
  </button>
  <div v-else class="shot nophoto" data-test="shot-text">
    <em class="badge" :class="{ ok: card.checked }" :title="sureNote(card) || undefined" data-test="badge"
      ><span v-if="saving" class="spinner mini" role="status" aria-label="Saving the fix" data-test="fix-saving" />{{ badge(card) }}<span v-if="!card.checked" class="sr-only">. {{ sureNote(card) }}</span></em
    >
    <span class="cap"><b v-if="named">{{ card.name }} · </b>{{ cardTime(card) }}<br /><small>{{ cameras }}</small></span>
  </div>
  <button
    v-if="fixable && card.photo != null"
    type="button"
    class="fixbtn"
    data-test="fix-open"
    :aria-expanded="!!fixing"
    :disabled="saving"
    :aria-label="`Wrong animal? ${card.name}, ${cardTime(card)}`"
    @click="emit('fix')"
  >
    Wrong animal?
  </button>
  <div v-if="failed" class="fixfail" role="alert" data-test="fix-failed">
    <p>{{ failed }}</p>
    <button type="button" data-test="fix-retry" @click="emit('retry')">Try again</button>
  </div>
  </div>
</template>

<style scoped>
.cardbox {
  display: flex;
  flex-direction: column;
  min-width: 0;
  background: var(--ch-card);
  border: 1px solid var(--ch-line);
  border-radius: 10px;
  overflow: hidden;
}
.cardbox > .shot {
  flex: 1 1 auto;
}
.cardbox.fixing {
  outline: 3px solid var(--ch-brand);
  outline-offset: 2px;
}
.fixbtn {
  align-self: flex-start;
  max-width: calc(100% - 16px);
  margin: 4px 8px 8px;
  min-height: 44px;
  padding: 4px 12px;
  border: 1px solid var(--ch-line);
  border-radius: 10px;
  background: var(--ch-control);
  color: var(--ch-ink);
  font: inherit;
  font-size: 14px;
}
.fixbtn:disabled {
  opacity: 0.5;
}
.fixfail {
  padding: 8px;
  border-top: 1px solid var(--ch-danger);
  font-size: 13px;
  overflow-wrap: anywhere;
}
.fixfail p {
  margin: 0 0 6px;
}
.fixfail button {
  min-height: 44px;
  padding: 0 14px;
  border-radius: 10px;
  border: 1px solid var(--ch-line);
  background: var(--ch-control);
  color: var(--ch-ink);
  font: inherit;
  font-weight: 600;
}
.shot {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  justify-content: flex-start;
  width: 100%;
  padding: 0;
  text-align: left;
  font: inherit;
  color: var(--ch-ink);
  background: none;
  border: 0;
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
.spinner.mini {
  display: inline-block;
  width: 9px;
  height: 9px;
  border-width: 1.5px;
  margin-right: 4px;
  vertical-align: -1px;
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
  max-width: calc(100% - 12px);
  line-height: 1.3;
  font-style: normal;
  font-size: 11px;
  padding: 2px 7px;
  border-radius: 10px;
  background: rgba(0, 0, 0, 0.72);
  color: #fff;
}
.many {
  position: absolute;
  right: 6px;
  bottom: 6px;
  font-style: normal;
  font-size: 11.5px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 10px;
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
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
/* a long animal name ("Very likely black bear") wraps in the box instead of running off a narrow card */
.nophoto {
  padding-top: 6px;
}
.nophoto .badge {
  align-self: flex-start;
  position: static;
  display: inline-block;
  margin: 0 6px;
  border-radius: 10px;
}
</style>
