<script setup lang="ts">
/**
 * How to: search every how-to (bundled in the app, so it works with no signal) and read one, with its steps, its
 * picture and its "Good to know" notes. /howto is the search and the list; /howto/:slug is one how-to. Tap the
 * picture to see it full screen and zoom in (tools/docs/zoom.js, the same as the docs website); ✕ or Back closes it.
 */
import { useBackButton } from '@ionic/vue';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AppPage from '../components/ui/AppPage.vue';
import UiRow from '../components/ui/UiRow.vue';
import UiSection from '../components/ui/UiSection.vue';
import { findHowtos, howto, howtoHtml, HOWTO_NOTES, HOWTO_SECTIONS, HOWTOS, noteHtml } from '../lib/howto';
import { GUIDE_GITHUB_URL, GUIDE_SITE_URL } from '../lib/guideLinks';
import { openExternal } from '../lib/platform/share';
import { markZoomable, openImageZoom, type ImageZoom } from '../../tools/docs/zoom.js';

const route = useRoute();
const router = useRouter();
const slug = computed(() => (typeof route.params.slug === 'string' ? route.params.slug : ''));
const current = computed(() => (slug.value ? howto(slug.value) : undefined));
const query = ref(typeof route.query.q === 'string' ? route.query.q : '');
const hits = computed(() => (query.value.trim() ? findHowtos(query.value) : []));
const groups = computed(() => HOWTO_SECTIONS.map((name) => ({ name, list: HOWTOS.filter((h) => h.section === name) })));
const notes = computed(() => (current.value?.disclaimers ?? []).map((id) => HOWTO_NOTES[id]).filter(Boolean));
// keep what was typed when coming back from a how-to
watch(query, (q) => {
  if (!slug.value) router.replace({ query: q.trim() ? { q: q.trim() } : {} });
});

function openHowto(s: string) {
  router.push(`/howto/${s}`);
}
// ---- a picture full screen, to zoom in
const article = ref<HTMLElement | null>(null);
let viewer: ImageZoom | null = null;
let back: { unregister: () => void } | null = null;
function closeViewer() {
  viewer?.close();
}
function openPicture(img: HTMLImageElement) {
  closeViewer();
  viewer = openImageZoom(img.currentSrc || img.src, img.alt, {
    onClose: () => {
      viewer = null;
      back?.unregister();
      back = null;
    },
  });
  // Android Back closes the picture first, before leaving the how-to
  const b = useBackButton?.(200, () => closeViewer()) as unknown;
  back = b && typeof (b as { unregister?: unknown }).unregister === 'function' ? (b as { unregister: () => void }) : null;
}
const mark = () => void nextTick(() => article.value && markZoomable(article.value));
watch(current, () => {
  closeViewer();
  mark();
});
onMounted(mark);
onBeforeUnmount(closeViewer);

/** Links inside a how-to: another how-to opens here; anything else in the browser. A picture opens full screen. */
function onArticleClick(e: MouseEvent) {
  const t = e.target as HTMLElement;
  if (t instanceof HTMLImageElement && !t.closest('a')) return openPicture(t);
  const a = t.closest('a');
  if (!a) return;
  e.preventDefault();
  if (a.dataset.howto) openHowto(a.dataset.howto);
  else if (/^https?:/i.test(a.href)) openExternal(a.href);
}
function onPictureKey(e: KeyboardEvent) {
  const t = e.target as HTMLElement;
  if (t instanceof HTMLImageElement && !t.closest('a')) {
    e.preventDefault();
    openPicture(t);
  }
}
function onSubmit() {
  if (hits.value[0]) openHowto(hits.value[0].slug);
}
</script>

<template>
  <AppPage :title="current ? 'How to' : 'How to…'">
    <template v-if="current">
      <article ref="article" class="howto" data-test="howto-article" @click="onArticleClick" @keydown.enter.space="onPictureKey">
        <p class="crumbs">{{ current.section }}</p>
        <h1>{{ current.title }}</h1>
        <p class="summary">{{ current.summary }}</p>
        <div class="body" v-html="howtoHtml(current)" />
        <aside v-if="notes.length" class="notes" data-test="howto-notes">
          <h2>Good to know</h2>
          <details v-for="n in notes" :key="n.title">
            <summary><b>{{ n.title }}:</b> <span v-html="n.short" /></summary>
            <div v-html="noteHtml(n.html)" />
          </details>
        </aside>
      </article>
    </template>
    <template v-else-if="slug">
      <p class="pad muted">That how-to isn't in this version of the app.</p>
    </template>
    <template v-else>
      <form class="find" role="search" @submit.prevent="onSubmit">
        <input
          v-model="query"
          type="search"
          enterkeyhint="search"
          autocomplete="off"
          aria-label="Search the how-tos"
          placeholder="What are you trying to do?"
        />
      </form>
      <template v-if="query.trim()">
        <p class="pad muted" aria-live="polite">
          {{ hits.length ? `${hits.length} how-to${hits.length === 1 ? '' : 's'}` : 'Nothing found. Try other words, or clear the box to see every how-to.' }}
        </p>
        <UiSection v-if="hits.length">
          <UiRow v-for="h in hits" :key="h.slug" :label="h.title" :sub="h.summary" data-test="howto-result" @click="openHowto(h.slug)" />
        </UiSection>
      </template>
      <template v-else>
        <p class="pad muted">Type what you want to do, like "share a spot", "property lines" or "gps is wrong". It works with no signal.</p>
        <UiSection v-for="g in groups" :key="g.name" :title="g.name">
          <UiRow v-for="h in g.list" :key="h.slug" :label="h.title" data-test="howto-row" @click="openHowto(h.slug)" />
        </UiSection>
      </template>
      <UiSection title="More help">
        <UiRow icon="book-open-outline" label="User guide" sub="Every how-to on one page · opens your browser" @click="openExternal(GUIDE_SITE_URL)" />
        <UiRow icon="open-in-new" label="User guide on GitHub" sub="The same guide, if the page above won't open" @click="openExternal(GUIDE_GITHUB_URL)" />
      </UiSection>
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
  padding: 12px 14px;
  font: inherit;
  font-size: 17px;
  border: 2px solid var(--ch-line);
  border-radius: 12px;
  background: var(--ch-card, var(--ion-background-color));
  color: var(--ch-ink);
}
.pad {
  margin: 10px 18px 0;
}
.howto {
  padding: 4px 18px 24px;
  color: var(--ch-ink);
  line-height: 1.5;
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
.notes :deep(a) {
  color: var(--ch-brand);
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
</style>
