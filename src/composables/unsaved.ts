/**
 * Forms with a Save button never lose what was typed without asking. A form says when it holds something unsaved and
 * how to put it back; leaving its screen (a tab, the menu, Back), or opening another form in its place, asks first.
 * Closing or reloading the browser tab gets the browser's own question.
 */
import { onUnmounted } from 'vue';
import type { Router } from 'vue-router';
import { confirmDialog } from './dialogs';

type Form = { dirty: () => boolean; drop: () => void };
const forms = new Set<Form>();

const ask = () => confirmDialog('Leave without saving?', 'What you changed here isn’t saved yet.', 'Leave without saving', true, 'Keep editing');

/** Asks if any of these forms holds something unsaved. True: nothing is, or it may go (and is put back as it was). */
async function mayLeave(which: Iterable<Form>): Promise<boolean> {
  const open = [...which].filter((f) => f.dirty());
  if (!open.length) return true;
  if (!(await ask())) return false;
  open.forEach((f) => f.drop());
  return true;
}

/**
 * Register a screen's form for as long as the screen exists. dirty: it holds something that isn't saved. drop: put it
 * back (the router keeps screens, so it would still be there on return). Gives the same question for use inside the
 * screen, before another form takes this one's place.
 */
export function useUnsaved(dirty: () => boolean, drop: () => void): () => Promise<boolean> {
  const form = { dirty, drop };
  forms.add(form);
  onUnmounted(() => forms.delete(form));
  return () => mayLeave([form]);
}

/** Once per app: ask before any move to another screen, and before the browser tab closes or reloads. */
export function guardUnsaved(router: Router) {
  // signed out or no owner yet: the form can't be saved from here anymore, so nothing holds that up
  router.beforeEach((to, from) => to.path === from.path || to.path === '/signin' || to.path === '/setup' || mayLeave(forms));
  window.addEventListener('beforeunload', (e) => {
    if ([...forms].some((f) => f.dirty())) e.preventDefault();
  });
}
