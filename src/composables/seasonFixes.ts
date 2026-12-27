/**
 * "Wrong animal?" fixes on a screen that shows the season log, without a redraw: the picked animal shows on its card
 * at once (only that visit changes, the card and its photo stay), the card shows a small spinner until the server
 * has it, and the fixes are saved one after another in the background (queueFix). Once all are saved, the server's
 * log replaces it quietly (the counts it worked out, photos it checked again). If one fails, the screen goes back to
 * what it showed without it and the card says what wasn't saved and why, with Try again (the choice is kept). When
 * trying again can't help (the photo went), or its card isn't on screen, a quiet message says it instead.
 */
import { reactive, type Ref } from 'vue';
import { applyFixLocally, canRetryFix, queueFix, whyNotSaved, type Correction, type FixPick, type FixPlace } from '../lib/fixAnimal';
import type { Season } from '../lib/serverPhotos';
import { cancelSame } from '../lib/sameThing';
import { applyPhotoFix, fixedLabels, type CardVisit, type PhotoLabel } from '../lib/visitPhotos';
import { toast } from './dialogs';

/** apply: the log with this fix in it (one visit, or one photo of it: lib/visitPhotos.ts applyPhotoFix). */
type Waiting = { apply: (s: Season) => Season; saved?: boolean };

/** What else shows the fix (the photo viewer's caption): show it now, put it back, or note that it's saved. */
export type FixHooks = { show?: () => void; back?: () => void; saved?: (r: Correction) => void };
/** A fix that wasn't saved, said on its card. photo: it was about this photo only. */
export type FixFailure = { text: string; retry: () => void; photo?: number };

/** onScreen: whether the card (by key) is there to say a failure on. */
export function useSeasonFixes(season: Ref<Season | null>, reload: () => Promise<Season | null>, onScreen: (key: string) => boolean = () => true) {
  /** Cards (by key) with a fix being saved: how many. */
  const saving = reactive(new Map<string, number>());
  /** Cards (by key) whose last fix wasn't saved. */
  const failed = reactive(new Map<string, FixFailure>());
  /**
   * The log as the server last sent it, and the fixes on top of it since, in order. A saved one stays in the list until
   * the server's own log is in: a fix of one photo counts its visit again from the visit's photos as they are now, so
   * when a later one fails, all of them are counted again without it.
   */
  let base: Season | null = null;
  let waiting: Waiting[] = [];
  const onTheWay = () => waiting.some((w) => !w.saved);
  /** Bumped when the screen starts over: answers for an older log are ignored. */
  let era = 0;

  const shown = () => (season.value = waiting.reduce((s, w) => w.apply(s), base!));
  const mark = (key: string, d: number) => {
    const n = (saving.get(key) ?? 0) + d;
    if (n > 0) saving.set(key, n);
    else saving.delete(key);
  };

  /** None on its way, some saved: the server's own log, quietly (no loading state; the cards and their photos stay). */
  async function settle() {
    if (onTheWay() || !waiting.length) return;
    const mine = era;
    const fresh = await reload().catch(() => null);
    if (!fresh || mine !== era) return;
    base = fresh;
    waiting = waiting.filter((x) => !x.saved);
    shown();
  }

  function fix(key: string, at: FixPlace, pick: FixPick, hooks?: FixHooks, one?: { photo: number; apply: (s: Season) => Season }) {
    if (!season.value) return;
    cancelSame();
    if (!onTheWay()) (base = season.value), (waiting = []);
    const w: Waiting = { apply: one?.apply ?? ((s) => applyFixLocally(s, at, pick, key)) };
    waiting.push(w);
    failed.delete(key);
    hooks?.show?.();
    season.value = w.apply(season.value);
    mark(key, 1);
    const mine = era;
    void queueFix(pick).then(
      (r) => {
        if (mine !== era) return;
        mark(key, -1);
        hooks?.saved?.(r);
        w.saved = true;
        void settle();
      },
      (e) => {
        const text = `Not saved: ${pick.name}. ${whyNotSaved(e)}`;
        if (mine !== era) return void toast(text, 4000); // the screen moved on: still say it
        mark(key, -1);
        waiting = waiting.filter((x) => x !== w);
        hooks?.back?.();
        shown();
        if (canRetryFix(e) && onScreen(key)) failed.set(key, { text, retry: () => fix(key, at, pick, hooks, one), ...(one ? { photo: one.photo } : {}) });
        else void toast(text, 4000);
        void settle(); // the ones saved before it
      },
    );
  }

  /** The screen starts over (another day's log, the screen left): forget the fixes' bookkeeping. */
  function reset() {
    era++;
    cancelSame();
    waiting = [];
    base = null;
    saving.clear();
    failed.clear();
  }

  /** What a fix on its way needs came in later (the visit's photos): show it now. */
  const redraw = () => void (waiting.length && base && shown());

  return { saving, failed, fix, reset, redraw };
}

/**
 * One photo of a visit fixed: only its own animals change (visit.photos), and the card with them: a doe visit with a
 * buck in it now is "Buck + Doe" at once.
 */
export function fixOnePhoto(fixes: Pick<ReturnType<typeof useSeasonFixes>, 'fix'>, key: string, visit: CardVisit, id: number, p: FixPick, more: FixHooks) {
  const photo = () => visit.photos?.find((x) => x.id === id);
  const from = 'from' in p.target ? p.target.from : undefined;
  let was: { labels: PhotoLabel[]; now?: string; correction?: number } | null = null;
  const show = () => {
    const x = photo();
    if (!x || x.saving) return;
    was = { labels: x.labels, now: x.now, correction: x.correction };
    const kind = x.labels.length > 1 && x.labels.some((l) => l.label === from) ? from! : null;
    Object.assign(x, { labels: fixedLabels(x.labels, kind, p), now: p.name, correction: undefined, saving: true });
  };
  const c = visit.card;
  fixes.fix(key, { group: c.group, start: c.start, cameras: c.cameras }, p, {
    show,
    back: () => {
      const x = photo();
      if (x && was) Object.assign(x, was, { saving: false });
    },
    saved: (r) => {
      const x = photo();
      if (x) Object.assign(x, { saving: false, ...(p.looked && x.labels.length < 2 ? { correction: r.correction_id } : {}) });
      more.saved?.(r);
    },
  }, {
    photo: id,
    apply: (s) => {
      if (!was) show(); // the visit's photos came in after the fix was picked
      return was ? applyPhotoFix(s, visit, id, was.labels, key) : s;
    },
  });
}
