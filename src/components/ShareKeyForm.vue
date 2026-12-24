<script setup lang="ts">
/**
 * What a buddy's share key can see, in the forecast web page's words (Settings → Sharing & access): Buddy's name,
 * then "What can they see?" as three big rows (Best times to hunt, Which days animals came, Trail-camera photos) and
 * "Which places?" as one picker (All my places, one property, or Pick cameras…). Which days animals came asks first
 * and shows the state-law notice while it's on. Trail-camera photos are turned on only on the web page, where the
 * owner reads and accepts the photo-sharing warning: here a key that has them keeps them, and they can be turned off.
 * Used to make a key and to edit one.
 */
import { computed, nextTick } from 'vue';
import { confirmDialog } from '../composables/dialogs';
import { ACTIVITY_NOTICE, forecastServer, SHARE_SCOPE_WORDS, type ServerProperty } from '../lib/forecastServer';
import { openExternal } from '../lib/platform/share';

/** places: "all", "pick" (properties and cameras checked one by one) or "p<id>" (one whole property). */
export type ShareForm = { label: string; forecast: boolean; activity: boolean; photos: boolean; places: string; properties: number[]; cameras: string[] };

const props = defineProps<{ modelValue: ShareForm; properties: ServerProperty[] | null; propertiesFailed?: boolean; notice?: string; idPrefix: string }>();
const emit = defineEmits<{ 'update:modelValue': [ShareForm] }>();

const f = computed(() => props.modelValue);
const set = (patch: Partial<ShareForm>) => emit('update:modelValue', { ...f.value, ...patch });
const notice = computed(() => props.notice || ACTIVITY_NOTICE);
const many = computed(() => (props.properties?.length ?? 0) > 1);
const canPick = computed(() => !!props.properties?.length);

async function setActivity(on: boolean) {
  // photos are of its visits: they go with it
  if (!on) return set({ activity: false, photos: false });
  const ok = await confirmDialog(
    'Share which days animals came?',
    `${notice.value}\n\nThey'll see recent visits and sighting counts as text, for the places you pick. Photos are a separate choice.`,
    'Turn on',
  );
  if (ok) set({ activity: true });
}

async function setPhotos(on: boolean) {
  if (!on) return set({ photos: false });
  // turned on only where the warning is read and accepted: the server's own web page
  const ok = await confirmDialog(
    'Turn on photos on the web page',
    "Trail-camera photos are turned on from your server's web page, where you read the photo-sharing warning first: Settings, Sharing & access, then this buddy. Some states limit sharing these: only if you trust them.",
    'Open the web page',
  );
  const url = forecastServer.pairing?.url;
  if (ok && url) await openExternal(`${url.replace(/\/+$/, '')}/#settings/sharing`);
}

const toggle = <T,>(list: T[], v: T, on: boolean) => (on ? [...new Set([...list, v])] : list.filter((x) => x !== v));
const checked = (e: Event) => (e.target as HTMLInputElement).checked;
/** Ask for the change, then show the real value: a row that asks first (or says no) isn't overruled by the box. */
function ask(e: Event, want: (on: boolean) => unknown, now: () => boolean) {
  const box = e.target as HTMLInputElement;
  void want(box.checked);
  void nextTick(() => (box.checked = now()));
}
const pickSub = computed(() =>
  props.properties?.length ? '' : props.propertiesFailed ? "Can't load your properties right now" : "This server doesn't list properties",
);
</script>

<template>
  <div class="form">
    <label class="field" :for="`${idPrefix}-label`">Buddy's name</label>
    <input
      :id="`${idPrefix}-label`"
      class="ch-input"
      :value="f.label"
      maxlength="80"
      autocomplete="off"
      placeholder="e.g. Hunting buddy"
      @input="set({ label: ($event.target as HTMLInputElement).value })"
    />

    <fieldset class="scopes">
      <legend class="field">What can they see?</legend>
      <label class="big" :class="{ on: f.forecast }">
        <input type="checkbox" :checked="f.forecast" :aria-label="SHARE_SCOPE_WORDS.forecast[0]" @change="set({ forecast: checked($event) })" />
        <span><b>{{ SHARE_SCOPE_WORDS.forecast[0] }}</b><small>{{ SHARE_SCOPE_WORDS.forecast[1] }}</small></span>
      </label>
      <label class="big" :class="{ on: f.activity }">
        <input type="checkbox" :checked="f.activity" :aria-label="SHARE_SCOPE_WORDS.activity[0]" @change="ask($event, setActivity, () => f.activity)" />
        <span><b>{{ SHARE_SCOPE_WORDS.activity[0] }}</b><small>{{ SHARE_SCOPE_WORDS.activity[1] }}</small></span>
      </label>
      <label class="big" :class="{ on: f.photos }">
        <input type="checkbox" :checked="f.photos" :aria-label="SHARE_SCOPE_WORDS.photos[0]" @change="ask($event, setPhotos, () => f.photos)" />
        <span>
          <b>{{ SHARE_SCOPE_WORDS.photos[0] }}</b>
          <small>{{ f.photos ? 'On: you accepted the photo-sharing warning on the web page. Uncheck to stop.' : SHARE_SCOPE_WORDS.photos[1] }}</small>
        </span>
      </label>
    </fieldset>
    <p v-if="f.activity" class="law" role="note">{{ notice }}</p>

    <label class="field" :for="`${idPrefix}-places`">Which places?</label>
    <select
      :id="`${idPrefix}-places`"
      class="ch-input places"
      :value="f.places"
      data-test="places"
      @change="set({ places: ($event.target as HTMLSelectElement).value })"
    >
      <option value="all">All my places</option>
      <template v-if="many">
        <option v-for="p in properties ?? []" :key="p.property_id" :value="`p${p.property_id}`">{{ p.name }}</option>
      </template>
      <option v-if="canPick || f.places === 'pick'" value="pick">Pick cameras…</option>
    </select>
    <p v-if="pickSub" class="sub">{{ pickSub }}</p>
    <template v-if="f.places === 'pick' && properties">
      <p v-if="many" class="sub">A whole property also covers cameras you add there later.</p>
      <div class="card picklist">
        <template v-for="p in properties" :key="p.property_id">
          <label v-if="many" class="pick">
            <input
              type="checkbox"
              :checked="f.properties.includes(p.property_id)"
              @change="set({ properties: toggle(f.properties, p.property_id, checked($event)) })"
            />
            <span><b>{{ p.name }}</b> (all of it)</span>
          </label>
          <label v-for="c in p.cameras" :key="c.camera" class="pick" :class="{ sub1: many }">
            <input
              type="checkbox"
              :checked="f.properties.includes(p.property_id) || f.cameras.includes(c.camera)"
              :disabled="f.properties.includes(p.property_id)"
              @change="set({ cameras: toggle(f.cameras, c.camera, checked($event)) })"
            />
            <span>{{ c.name || c.camera }}</span>
          </label>
        </template>
      </div>
    </template>
  </div>
</template>

<style scoped>
.form {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.field {
  font-size: 13px;
  font-weight: 600;
  color: var(--ch-sub);
  margin-top: 6px;
}
.scopes {
  border: 0;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
.scopes legend {
  padding: 0;
  margin-bottom: 8px;
}
.big {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  padding: 14px;
  border: 1px solid var(--ch-line);
  border-radius: 10px;
  min-height: 48px;
}
.big.on {
  border-color: var(--ch-brand);
  background: color-mix(in srgb, var(--ch-brand) 8%, transparent);
}
.big input {
  width: 22px;
  height: 22px;
  margin: 1px 0 0;
  flex-shrink: 0;
  accent-color: var(--ch-brand);
}
.big span {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.big b {
  font-size: 16px;
  font-weight: 600;
}
.big small,
.sub {
  font-size: 13px;
  line-height: 18px;
  color: var(--ch-sub);
}
.sub {
  margin: 0;
}
.card {
  border: 1px solid var(--ch-line);
  border-radius: 10px;
  overflow: hidden;
}
.law {
  margin: 0;
  padding: 10px 12px;
  border-radius: 10px;
  background: #fff4d6;
  color: #5b4500;
  font-size: 13px;
  line-height: 18px;
}
.pick {
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 12px 14px;
  border-bottom: 1px solid var(--ch-line);
  font-size: 15px;
}
.pick:last-child {
  border-bottom: 0;
}
.pick input {
  width: 20px;
  height: 20px;
  flex-shrink: 0;
  accent-color: var(--ch-brand);
}
.pick span {
  min-width: 0;
  overflow-wrap: anywhere;
}
.pick b {
  font-weight: 600;
}
.sub1 {
  padding-left: 46px;
}
</style>
