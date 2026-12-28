/**
 * "Wrong animal?" on the Gallery's open photo (GalleryViewer), as on the Season log: the same picker (FixAnimalSheet), the
 * same saving behind the closed picker (queueFix), the same offer after "Not an animal". What it's fixed to shows at
 * once; when it can't be saved it goes back and says so. The owner's only: with a share key nothing is asked or shown.
 */
import { computed, onBeforeUnmount, reactive, ref, shallowRef, watch, type Ref } from 'vue';
import { canFixAnimals, canRetryFix, queueFix, whyNotSaved, type FixPick, type FixTarget } from '../lib/fixAnimal';
import type { GalleryPhoto } from '../lib/gallery';
import { getPhotoAnimals, type PhotoAnimals } from '../lib/galleryAnimals';
import { cancelSame, waitForSame, type SameOffer, type SamePhoto } from '../lib/sameThing';
import { fixedLabels, photoWords } from '../lib/visitPhotos';
import { clearThings } from './clearThings';
import { toast } from './dialogs';

/** fixed: a fix is saved: counts and lists are old now (also when the photo is closed already). */
export function useGalleryFix(photo: Ref<GalleryPhoto | undefined>, server: () => boolean, fixed: () => void) {
  const can = computed(() => server() && canFixAnimals());
  const known = reactive(new Map<number, PhotoAnimals>());
  const saving = reactive(new Set<number>());
  /** The last fix of just that photo: fixing it again is about exactly that. */
  const corrections = new Map<number, number>();
  const failed = shallowRef<{ text: string; retry: () => void } | null>(null);
  const fixing = ref(false);
  const offer = shallowRef<SameOffer | null>(null);
  const id = computed(() => photo.value?.id);
  let gone = false;
  /** Bumped by every fix: an answer from before it is old. */
  let era = 0;

  async function load(k: number) {
    const mine = era;
    // no answer: no words and no button; the photo is there to see all the same
    const x = await getPhotoAnimals(k).catch(() => null);
    if (x && mine === era && !gone) known.set(k, x);
  }
  function closePanel() {
    fixing.value = false;
    offer.value = null;
  }
  watch(
    [id, can] as const,
    ([k, may]) => {
      closePanel();
      failed.value = null;
      cancelSame();
      if (k !== undefined && may && !known.has(k)) void load(k);
    },
    { immediate: true },
  );
  onBeforeUnmount(() => {
    gone = true;
    cancelSame();
  });

  const info = computed(() => (can.value && id.value !== undefined ? known.get(id.value) : undefined));
  const busy = computed(() => id.value !== undefined && saving.has(id.value));
  const nothing = computed(() => !!info.value && !info.value.labels.length && !info.value.said);
  const say = (x: PhotoAnimals) =>
    x.labels.length || x.said ? photoWords({ id: 0, ts: '', camera: '', labels: x.labels, ...(x.said ? { now: x.said } : {}) }, (l) => l) : 'No animal found';
  /** "Probably buck", "Checked by you: doe", "No animal found"; nothing for a photo without a date, which isn't counted. */
  const words = computed(() => (info.value && (photo.value?.ts || info.value.labels.length) ? say(info.value) : ''));
  const ask = computed(() => (!info.value?.fixable ? '' : nothing.value ? 'Is there an animal?' : 'Wrong animal?'));

  /** What the picker is about: this photo first; the whole visit is a tap away. */
  const sheet = computed(() => {
    const x = info.value,
      k = id.value;
    if (!x || k === undefined) return null;
    const labels = x.labels.map((l) => l.label),
      done = corrections.get(k),
      visit = done ? null : x.visit;
    const from = labels.length === 1 ? labels[0] : undefined;
    const target: FixTarget = done ? { correction_id: done } : visit ? { card: { ...visit } } : { photo_id: k, ...(from ? { from } : {}) };
    return { target, photo: visit ? k : null, only: !!visit, from: from ?? null, was: words.value, most: Math.max(1, ...x.labels.map((l) => l.count)), kinds: !done && labels.length > 1 ? labels : null };
  });
  function open() {
    if (!ask.value || busy.value) return;
    closePanel();
    cancelSame();
    failed.value = null;
    fixing.value = true;
  }

  function pick(p: FixPick, k = id.value) {
    const was = k === undefined ? undefined : known.get(k);
    closePanel();
    failed.value = null;
    cancelSame();
    if (k === undefined || !was || saving.has(k)) return;
    const from = 'from' in p.target ? p.target.from : 'card' in p.target ? p.target.card.group : undefined;
    const kind = was.labels.length > 1 && was.labels.some((l) => l.label === from) ? from! : null;
    const labels = fixedLabels(was.labels, kind, p);
    era++;
    known.set(k, { ...was, labels, said: labels.length ? null : p.name });
    saving.add(k);
    const here = () => !gone && id.value === k;
    void queueFix(p).then(
      (r) => {
        era++;
        saving.delete(k);
        if (p.looked && !kind && !('card' in p.target)) corrections.set(k, r.correction_id);
        else corrections.delete(k);
        fixed();
        again();
        void waitForSame(r, () => here() && !fixing.value).then((same) => same && (offer.value = same));
      },
      (e) => {
        saving.delete(k);
        known.set(k, was);
        const text = `Not saved: ${p.name}. ${whyNotSaved(e)}`;
        if (here() && canRetryFix(e)) failed.value = { text, retry: () => pick(p, k) };
        else void toast(text, 4000);
      },
    );
  }
  /** The visit's other photos may count as something else too: every answer is asked for again when it's needed. */
  function again() {
    if (gone) return;
    for (const k of [...known.keys()]) if (k !== id.value && !saving.has(k)) known.delete(k);
    if (id.value !== undefined && !saving.has(id.value)) void load(id.value);
  }
  async function clear(xs: SamePhoto[]) {
    offer.value = null;
    await clearThings(xs, () => {
      era++;
      again();
      fixed();
    });
  }

  return { can, words, ask, busy, failed, fixing, offer, sheet, panel: computed(() => (fixing.value && !!sheet.value) || !!offer.value), open, closePanel, pick, clear };
}
