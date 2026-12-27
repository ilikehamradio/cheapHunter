<script setup lang="ts">
/**
 * How to, in the server's pages: search the server's own how-tos and read one, with its steps, its pictures and its
 * "Good to know" notes. /howto is the search and the list; /howto/:slug is one how-to. A link to another how-to opens
 * here; a link to a website opens a new tab. Tap a picture to see it full screen and zoom in.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AppPage from '../../components/ui/AppPage.vue';
import UiButton from '../../components/ui/UiButton.vue';
import UiRow from '../../components/ui/UiRow.vue';
import UiCols from '../../components/ui/UiCols.vue';
import UiSection from '../../components/ui/UiSection.vue';
import { explainError } from '../../lib/forecastServer';
import { markZoomable, openImageZoom, type ImageZoom } from '../../lib/imageZoom.js';
import { leftCount } from '../cols';
import { origin } from '../host';
import { cleanHtml, findHowtos, loadHowtos, type Howtos } from '../howto';

const route = useRoute();
const router = useRouter();
const data = ref<Howtos | null>(null);
const error = ref('');
const loading = ref(false);
const slug = computed(() => (typeof route.params.slug === 'string' ? route.params.slug : ''));
const current = computed(() => (slug.value ? data.value?.list.find((h) => h.slug === slug.value) : undefined));
const query = ref(typeof route.query.q === 'string' ? route.query.q.slice(0, 200) : '');
const hits = computed(() => (data.value && query.value.trim() ? findHowtos(data.value, query.value) : []));
const groups = computed(() => (data.value?.sections ?? []).map((name) => ({ name, list: data.value!.list.filter((h) => h.section === name) })));
/** How many of them go in the left column on a wide screen. */
const half = computed(() => leftCount(groups.value.map((g) => g.list.length)));
const BASE = import.meta.env.BASE_URL;
const body = computed(() => (current.value ? cleanHtml(current.value.html, BASE) : ''));
const notes = computed(() =>
  (current.value?.notes ?? [])
    .map((id) => data.value?.notes[id])
    .filter((n): n is NonNullable<typeof n> => !!n)
    .map((n) => ({ title: n.title, short: cleanHtml(n.short, BASE), html: cleanHtml(n.html, BASE) })),
);

async function load() {
  if (loading.value) return;
  loading.value = true;
  error.value = '';
  try {
    data.value = await loadHowtos(origin());
    if (!data.value.list.length) error.value = 'This server has no how-tos to show.';
  } catch (e) {
    error.value = `The how-tos couldn’t be read. ${explainError(e)}`;
  } finally {
    loading.value = false;
  }
}
// keep what was typed when coming back from a how-to
watch(query, (q) => {
  if (!slug.value) void router.replace({ query: q.trim() ? { q: q.trim() } : {} });
});
const openHowto = (s: string) => void router.push(`/howto/${s}`);

// ---- a picture full screen, to zoom in
const article = ref<HTMLElement | null>(null);
let viewer: ImageZoom | null = null;
const closeViewer = () => viewer?.close();
function openPicture(img: HTMLImageElement) {
  closeViewer();
  viewer = openImageZoom(img.currentSrc || img.src, img.alt, { onClose: () => (viewer = null) });
}
const mark = () => void nextTick(() => article.value && markZoomable(article.value));
watch(body, () => {
  closeViewer();
  mark();
});
onMounted(() => void load().then(mark));
onBeforeUnmount(closeViewer);

/** Inside a how-to: another how-to opens here; a website opens in a new tab by itself; a picture opens full screen. */
function onArticleClick(e: MouseEvent) {
  const t = e.target as HTMLElement;
  if (t instanceof HTMLImageElement && !t.closest('a')) return openPicture(t);
  const a = t.closest('a');
  if (a?.dataset.howto) {
    e.preventDefault();
    openHowto(a.dataset.howto);
  }
}
function onPictureKey(e: KeyboardEvent) {
  const t = e.target as HTMLElement;
  if (t instanceof HTMLImageElement && !t.closest('a')) {
    e.preventDefault();
    openPicture(t);
  }
}
const onSubmit = () => hits.value[0] && openHowto(hits.value[0].slug);
</script>

<template>
  <AppPage :title="current ? 'How to' : 'How to…'">
    <template #actions>
      <span v-if="loading" class="spin" aria-label="Loading" />
    </template>
    <div v-if="error" class="pad" data-test="howto-error">
      <p class="bad" role="alert">{{ error }}</p>
      <div class="btns"><UiButton title="Try again" kind="secondary" icon="refresh" :loading="loading" data-test="howto-retry" @click="load" /></div>
    </div>
    <template v-else-if="data && current">
      <article ref="article" class="howto" data-test="howto-article" @click="onArticleClick" @keydown.enter.space="onPictureKey">
        <p class="crumbs">{{ current.section }}</p>
        <h1>{{ current.title }}</h1>
        <p class="summary">{{ current.summary }}</p>
        <!-- eslint-disable-next-line vue/no-v-html -- cleaned by cleanHtml: text tags, how-to and https links, the server's own pictures -->
        <div class="body" v-html="body" />
        <aside v-if="notes.length" class="notes" data-test="howto-notes">
          <h2>Good to know</h2>
          <details v-for="n in notes" :key="n.title">
            <!-- eslint-disable-next-line vue/no-v-html -->
            <summary><b>{{ n.title }}:</b> <span v-html="n.short" /></summary>
            <!-- eslint-disable-next-line vue/no-v-html -->
            <div v-html="n.html" />
          </details>
        </aside>
        <div class="btns end"><UiButton title="All how-tos" kind="secondary" data-test="howto-all" @click="router.push('/howto')" /></div>
      </article>
    </template>
    <template v-else-if="data && slug">
      <div class="pad">
        <p class="muted" data-test="howto-missing">That how-to isn’t in this version of the server.</p>
        <div class="btns"><UiButton title="All how-tos" kind="secondary" data-test="howto-all" @click="router.push('/howto')" /></div>
      </div>
    </template>
    <template v-else-if="data">
      <form class="find" role="search" @submit.prevent="onSubmit">
        <input v-model="query" type="search" enterkeyhint="search" autocomplete="off" maxlength="200" aria-label="Search the how-tos" placeholder="What are you trying to do?" data-test="howto-q" />
      </form>
      <template v-if="query.trim()">
        <p class="pad muted" aria-live="polite" data-test="howto-count">
          {{ hits.length ? `${hits.length} how-to${hits.length === 1 ? '' : 's'}` : 'Nothing found. Try other words, or clear the box to see every how-to.' }}
        </p>
        <UiCols v-if="hits.length">
          <UiSection>
            <UiRow v-for="h in hits" :key="h.slug" :label="h.title" :sub="h.summary" data-test="howto-result" @click="openHowto(h.slug)" />
          </UiSection>
        </UiCols>
      </template>
      <template v-else>
        <p class="pad muted">Type what you want to do, like “share with a buddy” or “add a camera”. It works without internet.</p>
        <UiCols>
          <UiSection v-for="g in groups.slice(0, half)" :key="g.name" :title="g.name">
            <UiRow v-for="h in g.list" :key="h.slug" :label="h.title" data-test="howto-row" @click="openHowto(h.slug)" />
          </UiSection>
          <template #more>
            <UiSection v-for="g in groups.slice(half)" :key="g.name" :title="g.name">
              <UiRow v-for="h in g.list" :key="h.slug" :label="h.title" data-test="howto-row" @click="openHowto(h.slug)" />
            </UiSection>
          </template>
        </UiCols>
      </template>
      <p class="pad muted foot">The forecast is a guide, not a promise, and not legal advice: always check your state’s regulations.</p>
      <p v-if="data.site" class="pad muted">The same how-tos are on the <a :href="data.site" target="_blank" rel="noopener noreferrer" data-test="howto-site">help website</a>.</p>
    </template>
  </AppPage>
</template>

<style scoped>
.find {
  position: sticky;
  top: 0;
  z-index: 1;
  padding: 12px 16px 4px;
  background: var(--ch-bg, var(--ion-background-color));
}
.find input {
  width: 100%;
  max-width: 760px;
  padding: 12px 14px;
  font: inherit;
  font-size: 17px;
  border: 2px solid var(--ch-field);
  border-radius: 12px;
  background: var(--ch-card, var(--ion-background-color));
  color: var(--ch-ink);
}
.pad {
  margin: 10px 18px 0;
}
.foot {
  margin-top: 18px;
  font-size: 13px;
}
.btns {
  display: flex;
  gap: 10px;
  margin-top: 10px;
}
.btns.end {
  margin-top: 18px;
}
.bad {
  color: var(--ch-danger);
  margin: 0;
}
.howto {
  padding: 4px 18px 24px;
  color: var(--ch-ink);
  line-height: 1.5;
  max-width: 760px;
}
.crumbs {
  margin: 8px 0 0;
  font-size: 13px;
  color: var(--ch-sub);
}
h1 {
  margin: 4px 0 6px;
  font-size: 22px;
  line-height: 1.25;
}
.summary {
  margin: 0 0 10px;
  color: var(--ch-sub);
}
.body :deep(img) {
  display: block;
  max-width: 100%;
  max-height: 70vh;
  margin: 10px auto;
  border: 1px solid var(--ch-line);
  border-radius: 10px;
}
.body :deep(ol),
.body :deep(ul) {
  padding-left: 22px;
}
.body :deep(li) {
  margin: 4px 0;
}
.body :deep(details) {
  margin: 10px 0;
}
.body :deep(summary),
.notes summary {
  cursor: pointer;
}
.body :deep(a),
.notes :deep(a),
.pad a {
  color: var(--ch-brand-ink);
}
.body :deep(blockquote) {
  margin: 10px 0;
  padding: 4px 12px;
  border-left: 4px solid var(--ch-line);
}
.body :deep(pre) {
  overflow-x: auto;
  font-size: 13px;
}
.body :deep(code) {
  overflow-wrap: anywhere;
}
.notes {
  margin-top: 18px;
  padding: 8px 12px;
  border: 1px solid #e2c36b;
  border-radius: 10px;
  background: rgba(226, 195, 107, 0.14);
}
.notes h2 {
  margin: 4px 0;
  font-size: 16px;
}
.notes details {
  margin: 6px 0;
  font-size: 15px;
}
.muted {
  color: var(--ch-sub);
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
