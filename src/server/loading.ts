/**
 * A screen's own files are fetched the first time it opens. The main screens' are fetched ahead, so moving between
 * them works with the server off (each then says so itself). For any other screen that can't be fetched: the server
 * is off (say so, the screen that is open stays), or it was updated since this page opened (open the address anew).
 */
import type { Router } from 'vue-router';
import { toast } from '../composables/dialogs';
import { TABS } from './nav';

export const SERVER_OFF = 'Can’t reach your server, so that screen can’t open. Check that it’s on, then try again.';
const FETCH_FAILED = /preload CSS|dynamically imported module|module script failed/i;
const AGAIN = 'chf-next-again';

export async function screenFailed(e: unknown, path: string): Promise<'other' | 'off' | 'again'> {
  if (!FETCH_FAILED.test(String((e as Error)?.message ?? e))) return 'other';
  const up = await fetch('/api/v1/health', { cache: 'no-store', signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false);
  // once per screen: a file that is still missing after a fresh start must not reload forever
  if (up && sessionStorage.getItem(AGAIN) !== path) {
    sessionStorage.setItem(AGAIN, path);
    location.assign(import.meta.env.BASE_URL.replace(/\/$/, '') + path);
    return 'again';
  }
  void toast(SERVER_OFF, 5000);
  return 'off';
}

export function watchLoading(router: Router): void {
  router.onError((e, to) => void screenFailed(e, to.fullPath));
  router.afterEach((to, _from, failure) => {
    if (!failure && sessionStorage.getItem(AGAIN) === to.fullPath) sessionStorage.removeItem(AGAIN);
  });
}

/** The main screens' files, fetched while nothing else is going on. */
export function fetchMainScreens(router: Router): void {
  for (const t of TABS) {
    const c = router.getRoutes().find((r) => r.path === t.path)?.components?.default;
    if (typeof c === 'function') void (c as () => Promise<unknown>)().catch(() => {});
  }
}
