<script setup lang="ts">
/**
 * Photos, in the new pages: bucks first, then the less common visitors, rarest first, each as a grid of the app's own
 * photo cards (SeasonShot), with the app's own viewer and "Wrong animal?" picker (FixAnimalSheet) for the owner. A fix
 * shows on its card at once with a small spinner; nothing reloads. Photos are shown, never stored in the browser.
 */
import { onIonViewDidLeave, onIonViewWillEnter, useIonRouter } from '@ionic/vue';
import { computed, reactive, ref } from 'vue';
import FixAnimalSheet from '../../components/FixAnimalSheet.vue';
import PhotoViewer, { type ViewerItem } from '../../components/PhotoViewer.vue';
import SeasonShot from '../../components/SeasonShot.vue';
import AppPage from '../../components/ui/AppPage.vue';
import UiButton from '../../components/ui/UiButton.vue';
import UiEmpty from '../../components/ui/UiEmpty.vue';
import { useSeasonFixes } from '../../composables/seasonFixes';
import { canFixAnimals, type FixPick } from '../../lib/fixAnimal';
import { explainError, forecastServer } from '../../lib/forecastServer';
import { badge, canSeePhotos, cardTime, fmtDay, getSeason, PhotoUrls, type DayCard, type Season } from '../../lib/serverPhotos';
import { galleries, skippedLine } from '../gallery';

const STEP = 12;

const router = useIonRouter();
const season = ref<Season | null>(null);
const loading = ref(false);
const error = ref('');
const shown = reactive<Record<string, number>>({});
const fixing = ref<string | null>(null);
const viewer = ref<{ items: ViewerItem[]; start: number } | null>(null);
let urls = new PhotoUrls(4, 600);
let open = false;

const admin = computed(() => forecastServer.pairing?.role === 'admin');
const guest = computed(() => !admin.value);
const allowed = computed(() => canSeePhotos(forecastServer.pairing));
const fixable = computed(() => canFixAnimals(forecastServer.pairing));
const list = computed(() => galleries(season.value));

async function load() {
  if (!allowed.value) return;
  loading.value = true;
  try {
    const s = await getSeason();
    if (!open) return;
    season.value = s;
    error.value = '';
  } catch (e) {
    error.value = explainError(e);
  } finally {
    loading.value = false;
  }
}
onIonViewWillEnter(() => {
  open = true;
  void load();
});
onIonViewDidLeave(() => {
  open = false;
  viewer.value = null;
  fixing.value = null;
  urls.clear();
  urls = new PhotoUrls(4, 600);
});

const fixes = useSeasonFixes(season, async () => (open && allowed.value ? getSeason() : null));
const camNames = (c: DayCard) => c.cameras.map((id) => season.value?.cameras[id] ?? id).join(' + ');
const fixWas = (c: DayCard) => `${badge(c)} · ${cardTime(c)}`;
const visible = (g: { group: string; cards: DayCard[] }) => g.cards.slice(0, shown[g.group] ?? STEP);

function picked(c: DayCard, p: FixPick) {
  fixing.value = null;
  fixes.fix(c.key, { group: c.group, start: c.start, cameras: c.cameras }, p);
}
function pickedInViewer(item: ViewerItem, p: FixPick) {
  const c = list.value.flatMap((g) => g.cards).find((x) => x.photo === item.id);
  if (c) picked(c, p);
}
function show(g: { cards: DayCard[] }, c: DayCard) {
  const items = g.cards.map((x) => ({
    id: x.photo as number,
    caption: `${x.name} · ${fmtDay(x.start.slice(0, 10))} · ${cardTime(x)} · ${camNames(x)}`,
    fix: fixable.value ? { target: { photo_id: x.photo as number, from: x.group }, from: x.group, was: fixWas(x) } : undefined,
  }));
  const start = g.cards.findIndex((x) => x.key === c.key);
  if (start >= 0) viewer.value = { items, start };
}
const teach = () => location.assign('/#teach');
</script>

<template>
  <AppPage title="Photos">
    <template #actions>
      <span v-if="loading" class="spin" aria-label="Loading" />
    </template>
    <UiEmpty v-if="!allowed" icon="image-off-outline" title="No photos with this key" body="The owner didn’t share photos with this key. The forecast and the Season log still work." data-test="photos-notallowed" />
    <template v-else>
      <div class="top">
        <p class="lead">Bucks first, then the less common visitors, rarest first. Every visit of every animal is in the Season log.</p>
        <UiButton v-if="admin" title="Upload" icon="upload" kind="secondary" data-test="photos-upload" @click="router.push('/forecast/upload')" />
      </div>
      <p v-if="error" class="err" role="alert" data-test="photos-error">{{ error }}</p>
      <template v-if="season">
        <section v-for="g in list" :key="g.group" class="gal" :data-test="`gallery-${g.group}`">
          <div class="head">
            <h2>{{ g.title }}</h2>
            <span class="count">{{ g.cards.length }}</span>
          </div>
          <div class="grid">
            <template v-for="c in visible(g)" :key="c.key">
              <SeasonShot :card="c" :urls="urls" :named="false" :cameras="`${fmtDay(c.start.slice(0, 10))} · ${camNames(c)}`" :guest="guest" :fixable="fixable" :fixing="fixing === c.key" :saving="fixes.saving.has(c.key)" @open="show(g, c)" @fix="fixing = fixing === c.key ? null : c.key" />
              <FixAnimalSheet
                v-if="fixing === c.key"
                class="sheet"
                :target="{ card: { group: c.group, start: c.start, end: c.end, cameras: c.cameras } }"
                :from="c.group"
                :was="fixWas(c)"
                :most="c.most"
                what="This visit"
                @close="fixing = null"
                @pick="(p) => picked(c, p)"
              />
            </template>
          </div>
          <div v-if="g.cards.length > visible(g).length" class="more">
            <UiButton :title="`Show ${Math.min(STEP * 2, g.cards.length - visible(g).length)} more (${g.cards.length - visible(g).length} left)`" kind="secondary" :data-test="`more-${g.group}`" @click="shown[g.group] = (shown[g.group] ?? STEP) + STEP * 2" />
          </div>
          <p v-if="g.skipped" class="note" :data-test="`skipped-${g.group}`">
            {{ skippedLine(g) }}
            <button v-if="admin" class="link" type="button" @click="teach">Check them in Teach</button>
          </p>
        </section>
        <UiEmpty
          v-if="!list.length"
          icon="image-outline"
          :title="season.first ? 'No bucks or less common visitors yet' : 'No photos yet'"
          :body="season.first ? 'Every visit so far is in the Season log.' : admin ? 'Upload some, or connect where your photos are in Settings.' : 'Nothing has been shared with this key yet.'"
          data-test="photos-empty"
        />
      </template>
      <p class="foot">Photos are shown, never stored in this browser.<template v-if="guest"> Photos where the server spotted a person or a vehicle are never shared.</template></p>
    </template>
    <PhotoViewer v-if="viewer" :items="viewer.items" :start="viewer.start" :guest="guest" @close="viewer = null" @fix="pickedInViewer" />
  </AppPage>
</template>

<style scoped>
.top {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 14px 16px 0;
}
.lead {
  flex: 1;
  margin: 0 4px;
  color: var(--ch-sub);
  font-size: 14px;
}
.top .ui-btn {
  flex: none;
}
.err {
  color: var(--ch-danger);
  margin: 12px 20px 0;
}
.gal {
  margin: 18px 16px 0;
}
.head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin: 0 4px 8px;
}
h2 {
  margin: 0;
  font-size: 13px;
  font-weight: 700;
  color: var(--ch-sub);
  text-transform: uppercase;
  letter-spacing: 0.6px;
}
.count {
  font-size: 15px;
  font-weight: 700;
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 10px;
}
.sheet {
  grid-column: 1 / -1;
}
.more {
  margin-top: 12px;
}
.note,
.foot {
  margin: 10px 4px 0;
  font-size: 13px;
  color: var(--ch-sub);
}
.foot {
  margin: 18px 20px 0;
}
.link {
  margin-left: 8px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--ch-brand);
  font: inherit;
  font-weight: 600;
  text-decoration: underline;
}
.spin {
  width: 18px;
  height: 18px;
  margin: 0 14px;
  border-radius: 50%;
  border: 2px solid var(--ch-line);
  border-top-color: var(--ch-brand);
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
