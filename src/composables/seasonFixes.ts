/**
 * "Wrong animal?" fixes on a screen that shows the season log, without a redraw: the picked animal shows on its card
 * at once (only that visit changes, the card and its photo stay), the card shows a small spinner until the server
 * has it, and the fixes are saved one after another in the background (queueFix). Once all are saved, the server's
 * log replaces it quietly (the counts it worked out, photos it checked again). If one fails, the screen goes back to
 * what it showed without it and a quiet message says so. A fix right after a fix, on the same card, works too.
 */
import { reactive, type Ref } from 'vue';
import { explainError } from '../lib/forecastServer';
import { applyFixLocally, FixNeedsUpdate, queueFix, type FixPick, type FixPlace } from '../lib/fixAnimal';
import type { Season } from '../lib/serverPhotos';
import { toast } from './dialogs';

type Waiting = { key: string; at: FixPlace; pick: FixPick };

export function useSeasonFixes(season: Ref<Season | null>, reload: () => Promise<Season | null>) {
  /** Cards (by key) with a fix being saved: how many. */
  const saving = reactive(new Map<string, number>());
  /** The log as the server has it, without the fixes still being saved. */
  let base: Season | null = null;
  let waiting: Waiting[] = [];
  /** Bumped when the screen starts over: answers for an older log are ignored. */
  let era = 0;

  const shown = () => (season.value = waiting.reduce((s, w) => applyFixLocally(s, w.at, w.pick), base!));
  const mark = (key: string, d: number) => {
    const n = (saving.get(key) ?? 0) + d;
    if (n > 0) saving.set(key, n);
    else saving.delete(key);
  };

  function fix(key: string, at: FixPlace, pick: FixPick) {
    if (!season.value) return;
    if (!waiting.length) base = season.value;
    const w: Waiting = { key, at, pick };
    waiting.push(w);
    season.value = applyFixLocally(season.value, at, pick);
    mark(key, 1);
    const mine = era;
    void queueFix(pick).then(
      async () => {
        mark(key, -1);
        if (mine !== era) return;
        waiting = waiting.filter((x) => x !== w);
        base = applyFixLocally(base!, at, pick);
        if (waiting.length) return;
        // all saved: the server's own log, quietly (no loading state; the cards and their photos stay)
        const fresh = await reload().catch(() => null);
        if (fresh && mine === era) {
          base = fresh;
          shown();
        }
      },
      (e) => {
        mark(key, -1);
        if (mine !== era) return;
        waiting = waiting.filter((x) => x !== w);
        shown();
        const why = e instanceof FixNeedsUpdate ? e.message : explainError(e);
        void toast(`That fix wasn't saved, so the card is back as it was. ${why}`, 4000);
      },
    );
  }

  /** The screen starts over (another day's log, the screen left): forget the fixes' bookkeeping. */
  function reset() {
    era++;
    waiting = [];
    base = null;
    saving.clear();
  }

  return { saving, fix, reset };
}
