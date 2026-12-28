/**
 * Back closes what's open over a page (the open photo, selecting) before it leaves the page: the phone's Back button,
 * and in a browser its Back too (an extra entry in the history while it's open, as lib/imageZoom.js does).
 */
import { useBackButton } from '@ionic/vue';
import { Capacitor } from '@capacitor/core';
import { onBeforeUnmount, watch, type Ref } from 'vue';

let count = 0;

/**
 * For a page that's shown again: the entry of something that was open when the page was left (another page opened over it)
 * is still in the browser's history, with nothing open any more. Passed over, or Back would once do nothing.
 */
export function skipLeftover() {
  if (!Capacitor.isNativePlatform() && window.history.state?.chOver) window.history.back();
}

export function useBackCloses(open: Ref<boolean>, close: () => void, priority: number) {
  let off: (() => void) | null = null;
  function start() {
    if (Capacitor.isNativePlatform()) {
      const b = useBackButton(priority, close) as unknown as { unregister?: () => void } | undefined;
      off = () => b?.unregister?.();
      return;
    }
    const mark = ++count;
    const pop = () => {
      // something open over this one was closed: this one's entry is the one on top again
      if (window.history.state?.chOver === mark) return;
      window.removeEventListener('popstate', pop);
      off = null;
      close();
    };
    window.history.pushState({ ...(window.history.state ?? {}), chOver: mark }, '');
    window.addEventListener('popstate', pop);
    off = () => {
      window.removeEventListener('popstate', pop);
      // only our own entry: another page opened meanwhile has its own by now
      if (window.history.state?.chOver === mark) window.history.back();
    };
  }
  const stop = () => {
    const f = off;
    off = null;
    f?.();
  };
  watch(open, (o) => (o ? off || start() : stop()), { immediate: true, flush: 'sync' });
  onBeforeUnmount(stop);
}
