<script setup lang="ts">
// The plain-words banner over a forecast shown from the copy saved on the phone.
import { computed } from 'vue';
import { savedCopyNotice } from '../lib/savedCopy';

const props = defineProps<{ fetched: number; what: 'server' | 'weather'; serverTrouble?: boolean; now?: number }>();
const notice = computed(() => savedCopyNotice(props.fetched, props.what, { serverTrouble: props.serverTrouble, now: props.now }));
</script>

<template>
  <div class="saved-copy" :class="{ old: !!notice.old }" role="status" data-test="saved-copy-banner">
    <strong>{{ notice.headline }}</strong>
    <span>{{ notice.detail }}</span>
    <span v-if="notice.old" class="old-note" data-test="saved-copy-old">{{ notice.old }}</span>
    <slot />
  </div>
</template>

<style scoped>
.saved-copy {
  margin: 12px 16px 0;
  padding: 10px 12px;
  border-radius: 10px;
  background: #fff4d6;
  color: #5b4500;
  font-size: 14px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.saved-copy strong {
  font-weight: 600;
}
.old-note {
  font-weight: 600;
  color: #8a3b00;
}
.saved-copy :deep(.sub) {
  font-size: 12px;
  opacity: 0.85;
}
</style>
