<script setup lang="ts">
/**
 * Opens what other apps share to Cheap Hunter (Android): places, photos, text. Shows nothing itself. It sits inside the
 * disclaimer gate (App.vue), so a share that opens the app for the first time waits on the phone until that's accepted.
 */
import { actionSheetController, alertController } from '@ionic/vue';
import { onBeforeUnmount, onMounted } from 'vue';
import { useShareNav } from '../composables/shareNav';
import { openIncoming } from '../lib/incomingLocation';
import { listenForIncoming, type Incoming } from '../lib/platform/incoming';

const nav = useShareNav();
let stop: (() => void) | null = null;
let gone = false;

/** A question left open would sit on top of what was just shared: it's closed, answering as its Cancel does. */
async function closeQuestions() {
  for (const c of [alertController, actionSheetController]) {
    for (let n = 0; n < 5; n++) {
      const top = await c.getTop().catch(() => undefined);
      if (!top || !(await top.dismiss(undefined, 'cancel').catch(() => false))) break;
    }
  }
  await new Promise((r) => setTimeout(r)); // whoever asked hears its answer first
}

/** One at a time, in the order they came. */
let last: Promise<unknown> = Promise.resolve();
function open(i: Incoming) {
  const clear = closeQuestions(); // at once: the one before may be waiting on its own question
  last = last
    .then(() => clear)
    .then(() => (gone ? undefined : openIncoming(i, nav)))
    .catch(() => {});
}

onMounted(async () => {
  const off = await listenForIncoming(open).catch(() => null);
  if (gone) off?.();
  else stop = off;
});
onBeforeUnmount(() => {
  gone = true;
  stop?.();
});
</script>

<template>
  <!-- nothing to show -->
</template>
