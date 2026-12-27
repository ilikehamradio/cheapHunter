<script setup lang="ts">
/**
 * One place's loose photos (the ones at its top, in no camera folder): the offer to move them into a folder, the
 * last yes with the write warning, the move's progress with Stop, Continue after a stop, and what was done. Nothing
 * moves without the owner's yes; the server copies, checks, then deletes, one photo at a time.
 */
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue';
import UiButton from '../../components/ui/UiButton.vue';
import { explainError } from '../../lib/forecastServer';
import { HttpError } from '../../lib/platform/http';
import { origin } from '../host';
import type { FolderRow } from '../photos';
import { askedWarning, createTidyClient, foundWords, itemsWords, jobPercent, NAMED, NEW_FOLDER, tidyBody, tidyView, type Tidy } from '../tidy';
import { plural } from '../camtools';

const props = defineProps<{ storage: { id: number; short: string; topThere: boolean; tidy: Tidy | null; folders: FolderRow[] }; cameras: { id: string; name: string }[] }>();
/** `overview`: the server's new folders overview after an action. `reload`: read the folders again. */
const emit = defineEmits<{ overview: [raw: unknown]; reload: [] }>();

const api = createTidyClient(origin());
const tidy = ref<Tidy | null>(props.storage.tidy);
const opened = ref(false);
const seenJob = ref(0);
const asking = ref(false);
const accepted = ref(false);
const busy = ref('');
const problem = ref('');
const said = ref('');
const form = reactive({ dest: NEW_FOLDER, folder: '', camera: '', name: '' });
let timer: ReturnType<typeof setTimeout> | null = null;
let alive = true;

const seenKey = (id: number) => `chf-tidy-seen-${id}`;
function wasSeen(id: number): boolean {
  try {
    return localStorage.getItem(seenKey(id)) === '1';
  } catch {
    return false;
  }
}
const job = computed(() => tidy.value?.job ?? null);
const scan = computed(() => tidy.value?.scan ?? null);
const view = computed(() => tidyView(tidy.value, { opened: opened.value, seen: !!job.value && (seenJob.value === job.value.id || wasSeen(job.value.id)) }));
const what = computed(() => itemsWords(scan.value?.photos ?? 0, scan.value?.videos ?? 0));
const total = computed(() => (scan.value?.photos ?? 0) + (scan.value?.videos ?? 0));
const joinable = computed(() => props.storage.folders.filter((f) => f.joinable));
const into = computed(() => joinable.value.find((f) => f.folder === form.dest) ?? null);
const camName = (id: string) => props.cameras.find((c) => c.id === id)?.name || id;
const canLook = computed(() => props.storage.topThere && view.value !== 'running' && view.value !== 'looking');

/** What the move will do, in plain words, for the last yes. */
const lead = computed(() => {
  const f = into.value;
  const folder = f ? f.folder : form.folder.trim();
  const cam = f ? `its camera ${camName(f.camera) || f.name}` : form.camera === NAMED ? `a new camera “${form.name.trim()}”` : form.camera ? `the camera ${camName(form.camera)}` : `a new camera “${folder}”`;
  return `Move ${what.value} from the top of ${props.storage.short} into ${f ? 'the folder' : 'a new folder'} “${folder}”, read as ${cam}. Each one is copied, the copy checked, then the original deleted${f ? '; a name that’s taken there gets ~2, nothing is overwritten' : ''}. Other files and hidden files stay where they are.`;
});

function poll() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!alive || job.value?.state !== 'running') return;
  timer = setTimeout(async () => {
    try {
      const t = await api.offer(props.storage.id);
      if (!alive) return;
      if (t?.job?.state !== 'running') return emit('reload');
      if (tidy.value) tidy.value = { ...tidy.value, job: t.job };
    } catch {
      /* a missed look: try again */
    }
    poll();
  }, 2000);
}
watch(
  () => props.storage.tidy,
  (t) => {
    tidy.value = t;
    asking.value = false;
    if (!form.folder) form.folder = t?.defaultFolder ?? '';
    poll();
  },
  { immediate: true },
);
onBeforeUnmount(() => {
  alive = false;
  if (timer) clearTimeout(timer);
});

const why = (e: unknown) => (e instanceof HttpError && e.detail ? e.detail : explainError(e));
async function run(name: string, f: () => Promise<void>) {
  if (busy.value) return;
  busy.value = name;
  problem.value = '';
  said.value = '';
  try {
    await f();
  } catch (e) {
    const w = askedWarning(e);
    if (w && tidy.value) {
      tidy.value = { ...tidy.value, warning: w };
      accepted.value = false;
      problem.value = 'Read the note below and check the box first.';
    } else problem.value = why(e);
  } finally {
    busy.value = '';
  }
}

function ask() {
  const b = tidyBody(form, null);
  problem.value = 'missing' in b ? b.missing : '';
  if ('missing' in b) return;
  accepted.value = false;
  asking.value = true;
}
const move = () =>
  run('move', async () => {
    const b = tidyBody(form, tidy.value?.warning ?? null);
    if ('missing' in b) throw new HttpError(400, b.missing);
    const ov = await api.start(props.storage.id, b.body);
    asking.value = false;
    opened.value = false;
    emit('overview', ov);
  });
const stop = () => run('stop', async () => emit('overview', await api.stop(props.storage.id)));
const resume = () =>
  run('resume', async () => {
    await api.resume(props.storage.id, tidy.value?.warning ?? null);
    emit('reload');
  });
const leave = () =>
  run('leave', async () => {
    const ov = await api.dismiss(props.storage.id);
    opened.value = false;
    emit('overview', ov);
  });
const look = () =>
  run('look', async () => {
    const t = await api.scan(props.storage.id);
    if (!t) return;
    tidy.value = { ...t, scanning: false, job: t.job && t.job.state !== 'done' ? t.job : null };
    opened.value = true;
    poll();
  });
function ok() {
  const id = job.value?.id ?? 0;
  try {
    localStorage.setItem(seenKey(id), '1');
  } catch {
    /* private mode: it stays closed until the page is opened again */
  }
  seenJob.value = id;
}
const needsYes = computed(() => !!tidy.value?.warning && !accepted.value);
</script>

<template>
  <div v-if="view !== 'none' || canLook" class="tidy" :data-test="`tidy-${storage.id}`" aria-live="polite">
    <template v-if="view === 'running' && job">
      <p><b>Moving photos into “{{ job.folder }}”…</b> {{ (job.done + job.skipped + job.failed).toLocaleString('en-US') }} of {{ itemsWords(job.total - job.videos, job.videos) }} done.</p>
      <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="jobPercent(job)"><i :style="{ width: `${jobPercent(job)}%` }" /></div>
      <p class="note">Each photo is copied, the copy checked, then the original deleted. You can leave this page: it goes on, and picks up where it stopped if the server restarts.</p>
      <div class="btns"><UiButton title="Stop after this photo" kind="secondary" :loading="busy === 'stop'" data-test="tidy-stop" @click="stop" /></div>
    </template>

    <template v-else-if="view === 'stopped' && job">
      <p><b>Moving photos into “{{ job.folder }}” {{ job.state === 'stopped' ? 'is stopped' : 'stopped' }}.</b> {{ plural(job.done, 'photo') }} moved, {{ job.left.toLocaleString('en-US') }} still at the top. Nothing was lost: every photo is in one place or the other.</p>
      <p v-if="job.error" class="bad">{{ job.error }}</p>
      <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="jobPercent(job)"><i :style="{ width: `${jobPercent(job)}%` }" /></div>
      <template v-if="tidy?.warning">
        <p class="wtitle">{{ tidy.warning.title }}</p>
        <ul class="points"><li v-for="p in tidy.warning.points" :key="p">{{ p }}</li></ul>
        <label class="yes"><input v-model="accepted" type="checkbox" data-test="tidy-accept" /><span>{{ tidy.warning.accept }}</span></label>
      </template>
      <div class="btns"><UiButton title="Continue" :disabled="needsYes" :loading="busy === 'resume'" data-test="tidy-resume" @click="resume" /></div>
    </template>

    <template v-else-if="view === 'done' && job">
      <p><b>Done: {{ itemsWords(job.done - job.videosDone, job.videosDone) }} moved into “{{ job.folder }}”</b>, read as the camera {{ camName(job.camera) }}. Photos the server had read keep their results.</p>
      <p class="note">Rename that folder or split it into camera folders whenever you like: this screen keeps up. Other files and hidden files were left where they were.</p>
      <template v-if="job.failed">
        <p class="note">{{ plural(job.failed, 'photo') }} couldn’t be moved and {{ job.failed === 1 ? 'is' : 'are' }} still at the top:</p>
        <ul class="points"><li v-for="x in job.failures" :key="x.path">{{ x.path }}{{ x.error ? ` · ${x.error}` : '' }}</li></ul>
      </template>
      <p v-if="job.skipped" class="note">{{ plural(job.skipped, 'photo') }} {{ job.skipped === 1 ? 'was gone before it' : 'were gone before they' }} could be moved.</p>
      <div class="btns"><UiButton title="OK" kind="secondary" data-test="tidy-ok" @click="ok" /></div>
    </template>

    <p v-else-if="view === 'looking'" class="note">Looking for loose photos at the top of this place…</p>
    <p v-else-if="view === 'problem'" class="bad">{{ scan?.error }}</p>

    <template v-else-if="view === 'empty'">
      <p class="note">No loose photos at the top of this place: every photo is in a folder.</p>
      <div class="btns"><UiButton title="OK" kind="secondary" data-test="tidy-close" @click="opened = false" /></div>
    </template>

    <template v-else-if="view === 'later'">
      <p class="note">{{ what }} at the top of this place {{ total === 1 ? 'isn’t' : 'aren’t' }} in a camera folder.</p>
      <div class="btns"><UiButton title="Move them into a folder…" kind="secondary" data-test="tidy-open" @click="opened = true" /></div>
    </template>

    <template v-else-if="(view === 'offer' || view === 'locked') && scan">
      <p><b>We found {{ what }} at the top of this place that {{ total === 1 ? 'isn’t' : 'aren’t' }} in a camera folder.</b></p>
      <p class="note">{{ foundWords(scan) }}</p>
      <template v-if="view === 'locked'">
        <p class="bad">{{ tidy?.problem || 'The server can’t write to this place, so it can’t move them.' }}</p>
        <p class="note">You can still pick their camera in the list above.</p>
        <div class="btns"><UiButton title="Leave them where they are" kind="secondary" :loading="busy === 'leave'" data-test="tidy-leave" @click="leave" /></div>
      </template>
      <template v-else-if="!asking">
        <p>Move them into a folder so you can sort them later?</p>
        <label class="field">Move them into
          <select v-model="form.dest" data-test="tidy-dest">
            <option :value="NEW_FOLDER">A new folder…</option>
            <option v-for="f in joinable" :key="f.folder" :value="f.folder">{{ f.folder }}{{ f.camera && camName(f.camera) !== f.folder ? ` (${camName(f.camera)})` : '' }}</option>
          </select>
        </label>
        <p v-if="into" class="note">They join the folder {{ into.folder }} and its camera {{ camName(into.camera) || into.name }}. A name that’s taken there gets ~2: nothing is overwritten.</p>
        <template v-else>
          <label class="field">New folder’s name<input v-model="form.folder" type="text" maxlength="100" data-test="tidy-folder" /></label>
          <label class="field">Camera for these photos
            <select v-model="form.camera" data-test="tidy-camera">
              <option value="">A new camera (the folder’s name)</option>
              <option v-for="c in cameras" :key="c.id" :value="c.id">{{ c.name }}</option>
              <option :value="NAMED">A new camera named…</option>
            </select>
          </label>
          <label v-if="form.camera === NAMED" class="field">New camera’s name<input v-model="form.name" type="text" maxlength="64" data-test="tidy-name" /></label>
        </template>
        <p class="note">Photos and trail-cam videos move (videos aren’t checked for animals). This writes to your storage: keep your own backup.</p>
        <div class="btns">
          <UiButton :title="`Move ${what}…`" data-test="tidy-go" @click="ask" />
          <UiButton title="Leave them where they are" kind="secondary" :loading="busy === 'leave'" data-test="tidy-leave" @click="leave" />
        </div>
      </template>
      <template v-else>
        <p class="wtitle">Move these photos?</p>
        <p data-test="tidy-lead">{{ lead }}</p>
        <template v-if="tidy?.warning">
          <p class="wtitle">{{ tidy.warning.title }}</p>
          <ul class="points"><li v-for="p in tidy.warning.points" :key="p">{{ p }}</li></ul>
          <label class="yes"><input v-model="accepted" type="checkbox" data-test="tidy-accept" /><span>{{ tidy.warning.accept }}</span></label>
        </template>
        <p v-else class="note"><b>This changes files in your storage.</b> It’s your storage and your responsibility: keep your own backup of it. If the move stops partway, nothing is lost.</p>
        <div class="btns">
          <UiButton title="Move photos" :disabled="needsYes" :loading="busy === 'move'" data-test="tidy-move" @click="move" />
          <UiButton title="Cancel" kind="secondary" :disabled="busy === 'move'" data-test="tidy-cancel" @click="asking = false" />
        </div>
      </template>
    </template>

    <p v-if="problem" class="bad" role="alert" data-test="tidy-problem">{{ problem }}</p>
    <div v-if="canLook && view !== 'offer' && view !== 'locked' && view !== 'stopped'" class="btns"><UiButton title="Look for loose photos" kind="ghost" icon="refresh" :loading="busy === 'look'" data-test="tidy-look" @click="look" /></div>
  </div>
</template>

<style scoped>
.tidy {
  padding: 12px 14px;
  font-size: 14px;
}
.tidy p {
  margin: 0 0 10px;
}
.note {
  font-size: 13px;
  color: var(--ch-sub);
}
.bad {
  color: var(--ch-danger);
}
.wtitle {
  font-weight: 600;
}
.points {
  margin: 0 0 10px;
  padding-left: 20px;
  font-size: 13px;
  color: var(--ch-sub);
  overflow-wrap: anywhere;
}
.points li {
  margin-bottom: 4px;
}
.field {
  display: block;
  margin: 0 0 10px;
  font-size: 13px;
  color: var(--ch-sub);
}
.field select,
.field input {
  display: block;
  width: 100%;
  margin-top: 4px;
  padding: 9px 10px;
  border: 1px solid var(--ch-field);
  border-radius: 8px;
  background: var(--ch-control);
  color: var(--ch-ink);
  font: inherit;
}
.yes {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  margin: 0 0 10px;
}
.yes input {
  margin-top: 3px;
}
.btns {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 10px;
}
.bar {
  height: 6px;
  margin: 0 0 10px;
  border-radius: 3px;
  background: var(--ch-line);
  overflow: hidden;
}
.bar i {
  display: block;
  height: 100%;
  background: var(--ch-brand);
}
</style>
