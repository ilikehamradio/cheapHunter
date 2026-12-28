<script setup lang="ts">
/**
 * What a buddy's share key can see, in the forecast web page's words (Settings → Sharing & access): Buddy's name,
 * then "What can they see?" as three big rows (Best times to hunt, Which days animals came, Trail-camera photos) and
 * "Which places?" as one picker (All my places, one property, or Pick cameras…). Which days animals came asks first
 * and shows the state-law notice while it's on. Trail-camera photos check Which days animals came too, with no
 * dialog: until the server has the owner's one acceptance, its short photos note shows here with its own box (it
 * stands in for the state-law notice, so nothing asks twice); after it, photos are a plain checkbox. An older server
 * turns photos on only on its own web page: then this offers to open it.
 *
 * A server that has them offers two kinds of key: Standard (the above), or Privileged, for a property's owner: a
 * checklist of everything there is to look at, in the server's words, with its own short note, and the property to pick
 * right under the kind. "Who are they?" is the owner's own label and changes nothing. Used to make a key and to edit one.
 */
import { computed, nextTick } from 'vue';
import { confirmDialog } from '../composables/dialogs';
import { ACTIVITY_NOTICE, dayOnly, forecastServer, SHARE_SCOPE_WORDS, type PhotosAccepted, type PhotosNote, PRIVILEGED_NOTED, RELATION_MAX, type ServerProperty, type ShareItem, type ShareTier, type ShareTiers } from '../lib/forecastServer';
import { openExternal } from '../lib/platform/share';
import SharePlaces from './SharePlaces.vue';

/** places: "all", "pick" (properties and cameras checked one by one) or "p<id>" (one whole property). */
/** photosAck: the photos note's box ("note" mode only). */
export type ShareForm = {
  label: string;
  forecast: boolean;
  activity: boolean;
  photos: boolean;
  photosAck: boolean;
  /** "": a Privileged key's property isn't picked yet. */
  places: string;
  properties: number[];
  cameras: string[];
  relation: string;
  tier: ShareTier;
  /** What a Privileged key can look at (ShareTiers items), and its note's box. */
  items: string[];
  itemsAck: boolean;
};

const props = defineProps<{
  modelValue: ShareForm;
  properties: ServerProperty[] | null;
  propertiesFailed?: boolean;
  notice?: string;
  idPrefix: string;
  /** How photos turn on with this server (ShareKeyList.photos); left out: as an older server ("web"). */
  photosMode?: 'plain' | 'note' | 'web';
  photosNote?: PhotosNote | null;
  photosAccepted?: PhotosAccepted | null;
  /** The kinds of key this server has; null: Standard only (an older server), nothing to choose. */
  tiers?: ShareTiers | null;
  /** The page asked to save without the note's box checked: say so by the box. */
  ackMissing?: boolean;
  /** The page asked to save a Privileged key with no property picked. */
  placeMissing?: boolean;
}>();
const emit = defineEmits<{ 'update:modelValue': [ShareForm] }>();

const f = computed(() => props.modelValue);
const set = (patch: Partial<ShareForm>) => emit('update:modelValue', { ...f.value, ...patch });
const notice = computed(() => props.notice || ACTIVITY_NOTICE);
const many = computed(() => (props.properties?.length ?? 0) > 1);
const mode = computed(() => (props.photosMode === 'note' && !props.photosNote ? 'web' : (props.photosMode ?? 'web')));
/** The short note shows while photos are checked, until the server has the acceptance. */
const showNote = computed(() => f.value.photos && mode.value === 'note' && !!props.photosNote);

async function setActivity(on: boolean) {
  // photos are of its visits: they go with it
  if (!on) return set({ activity: false, photos: false, photosAck: false });
  const ok = await confirmDialog(
    'Share which days animals came?',
    `${notice.value}\n\nThey'll see recent visits and sighting counts as text, for the places you pick. Photos are a separate choice.`,
    'Turn on',
  );
  if (ok) set({ activity: true });
}

async function setPhotos(on: boolean) {
  if (!on) return set({ photos: false, photosAck: false });
  // the server takes the note once (or has it): photos bring Which days animals came, and nothing else asks
  if (mode.value !== 'web') return set({ photos: true, activity: true });
  // an older server: turned on only where its warning is read and accepted, the server's own web page
  const ok = await confirmDialog(
    'Turn on photos on the web page',
    "Trail-camera photos are turned on from your server's web page, where you read the photo-sharing warning first: Settings, Sharing & access, then this buddy. Some states limit sharing these: only if you trust them.",
    'Open the web page',
  );
  const url = forecastServer.pairing?.url;
  if (ok && url) await openExternal(`${url.replace(/\/+$/, '')}/#settings/sharing`);
}

// ---- the kind of key
const where = computed(() => ({ form: f.value, properties: props.properties, propertiesFailed: props.propertiesFailed, idPrefix: props.idPrefix, theirs: priv.value, missing: props.placeMissing }));
const priv = computed(() => f.value.tier === 'privileged' && !!props.tiers);
const items = computed<ShareItem[]>(() => props.tiers?.privileged.items ?? []);
/** With several places, a Privileged key starts with none picked: whose property it is, is never assumed. */
function setTier(tier: ShareTier) {
  const places = tier === 'privileged' && (many.value || props.propertiesFailed) && f.value.places === 'all' ? '' : tier === 'standard' && !f.value.places ? 'all' : f.value.places;
  const list = f.value.items.length ? f.value.items : items.value.filter((i) => i.default).map((i) => i.id);
  set({ tier, places, items: list, itemsAck: false });
}
/** Checking one brings what it needs (saving the Gallery); unchecking one takes what needed it along. */
function setItem(id: string, on: boolean) {
  const now = new Set(f.value.items);
  const needs = (x: string) => items.value.find((i) => i.id === x)?.needs ?? [];
  const lacks = (x: string) => needs(x).length > 0 && !needs(x).some((n) => now.has(n));
  if (on) {
    let x = id;
    now.add(x);
    while (lacks(x)) now.add((x = needs(x).at(-1)!));
  } else {
    now.delete(id);
    for (let gone; (gone = [...now].filter(lacks)).length; ) gone.forEach((x) => now.delete(x));
  }
  const left = items.value.map((i) => i.id).filter((x) => now.has(x));
  set({ items: left, ...(left.some((x) => PRIVILEGED_NOTED.includes(x)) ? {} : { itemsAck: false }) });
}
const noted = computed(() => priv.value && f.value.items.some((x) => PRIVILEGED_NOTED.includes(x)));
/** The note in front of them: the photos one (Standard), or the Privileged one. Its box is the same either way. */
const box = computed(() =>
  priv.value
    ? noted.value && !props.tiers!.accepted
      ? { note: props.tiers!.note, on: f.value.itemsAck, set: (on: boolean) => set({ itemsAck: on }), err: 'Check the box above to make this key, or uncheck the season log, photos and the Gallery.' }
      : null
    : showNote.value && props.photosNote
      ? { note: props.photosNote, on: f.value.photosAck, set: (on: boolean) => set({ photosAck: on }), err: 'Check the box above to turn on photos, or uncheck Trail-camera photos.' }
      : null,
);
const lawText = computed(() => (priv.value ? (noted.value ? `${notice.value} Check your state's regulations.` : '') : f.value.activity ? notice.value : ''));

const checked = (e: Event) => (e.target as HTMLInputElement).checked;
/** Ask for the change, then show the real value: a row that asks first (or says no) isn't overruled by the box. */
function ask(e: Event, want: (on: boolean) => unknown, now: () => boolean) {
  const box = e.target as HTMLInputElement;
  void want(box.checked);
  void nextTick(() => (box.checked = now()));
}
const photosSub = computed(() => {
  if (!f.value.photos) return SHARE_SCOPE_WORDS.photos[1];
  if (props.photosAccepted) return `On: you accepted the note about sharing photos on ${dayOnly(props.photosAccepted.at)}. Uncheck to stop.`;
  if (mode.value === 'web') return 'On: you accepted the photo-sharing warning on the web page. Uncheck to stop.';
  return 'On once you check the box below. Uncheck to stop.';
});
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
    <template v-if="tiers">
      <label class="field" :for="`${idPrefix}-relation`">Who are they? (optional)</label>
      <input
        :id="`${idPrefix}-relation`"
        class="ch-input"
        :value="f.relation"
        :maxlength="RELATION_MAX"
        autocomplete="off"
        data-test="relation"
        @input="set({ relation: ($event.target as HTMLInputElement).value })"
      />
      <div v-if="tiers.relations.length" class="chips">
        <button v-for="r in tiers.relations" :key="r" type="button" class="chip" data-test="relation-chip" @click="set({ relation: r })">{{ r }}</button>
      </div>
      <p class="sub">Only you see this. It doesn't change what they can see.</p>

      <fieldset class="scopes" data-test="tiers">
        <legend class="field">What kind of key?</legend>
        <label v-for="t in (['standard', 'privileged'] as const)" :key="t" class="big" :class="{ on: f.tier === t }">
          <input type="radio" :name="`${idPrefix}-tier`" :value="t" :checked="f.tier === t" :aria-label="tiers[t].name" :data-test="`tier-${t}`" @change="setTier(t)" />
          <span><b>{{ tiers[t].name }}</b><small>{{ tiers[t].text }}</small></span>
        </label>
      </fieldset>
    </template>

    <SharePlaces v-if="priv" v-bind="where" @set="set" />
    <fieldset v-if="priv" class="scopes">
      <legend class="field">What can they look at?</legend>
      <p class="sub">Everything is on except photos with people or vehicles. Uncheck what you'd rather keep to yourself.</p>
      <div class="grid">
        <label v-for="i in items" :key="i.id" class="big" :class="{ on: f.items.includes(i.id) }">
          <input type="checkbox" :checked="f.items.includes(i.id)" :aria-label="i.name" :data-test="`item-${i.id}`" @change="setItem(i.id, checked($event))" />
          <span><b>{{ i.name }}</b><small>{{ i.text }}</small></span>
        </label>
      </div>
    </fieldset>
    <fieldset v-else class="scopes">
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
          <small>{{ photosSub }}</small>
        </span>
      </label>
    </fieldset>
    <p v-if="priv && f.items.includes('people') && tiers?.peopleNotice" class="law" role="note" data-test="people-notice">{{ tiers.peopleNotice }}</p>
    <div v-if="box" class="note" role="group" :aria-label="box.note.title" :data-test="`${priv ? 'privileged' : 'photos'}-note`">
      <b>{{ box.note.title }}</b>
      <p>{{ box.note.text }}</p>
      <details>
        <summary>More about this</summary>
        <ul>
          <li v-for="(p, i) in box.note.points" :key="i">{{ p }}</li>
        </ul>
        <p v-if="box.note.once">{{ box.note.once }}</p>
      </details>
      <label class="ack">
        <input
          :id="`${idPrefix}-photos-ack`"
          type="checkbox"
          :checked="box.on"
          :data-test="`${priv ? 'privileged' : 'photos'}-ack`"
          @change="box.set(checked($event))"
        />
        <span>{{ box.note.accept }}</span>
      </label>
      <p v-if="ackMissing && !box.on" class="err" role="alert">{{ box.err }}</p>
    </div>
    <p v-else-if="lawText" class="law" role="note">{{ lawText }}</p>

    <SharePlaces v-if="!priv" v-bind="where" @set="set" />
  </div>
</template>

<style scoped>
.form {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
  gap: 8px;
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.chip {
  min-height: 40px;
  padding: 6px 14px;
  border: 1px solid var(--ch-line);
  border-radius: 20px;
  background: var(--ch-soft);
  color: var(--ch-ink);
  font: inherit;
  font-size: 14px;
}
.err {
  margin: 0;
  font-size: 14px;
  color: var(--ch-danger);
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
  line-height: 1.38;
  color: var(--ch-sub);
}
.sub {
  margin: 0;
}
.law {
  margin: 0;
  padding: 10px 12px;
  border-radius: 10px;
  background: #fff4d6;
  color: #5b4500;
  font-size: 13px;
  line-height: 1.38;
}
.note {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px;
  border-radius: 10px;
  background: #fff4d6;
  color: #5b4500;
  font-size: 14px;
  line-height: 1.43;
}
.note p,
.note ul {
  margin: 0;
}
.note ul {
  padding-left: 20px;
}
.note li {
  margin: 4px 0;
}
.note summary {
  cursor: pointer;
  font-weight: 600;
  padding: 8px 0;
  min-height: 24px;
}
.note .ack {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  font-weight: 600;
  padding: 6px 0;
}
.note .ack input {
  width: 22px;
  height: 22px;
  margin: 0;
  flex-shrink: 0;
  accent-color: var(--ch-brand);
}
.note .err {
  color: #a3001b;
  font-weight: 600;
}
</style>
