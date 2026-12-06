<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue';
import { DISCLAIMER_ACCEPT, DISCLAIMER_TITLE, DISCLAIMER_VERSION } from '../lib/legal';
import { setSettings, settings, settingsLoaded } from '../lib/settings';
import DisclaimerContent from './DisclaimerContent.vue';
import MdiIcon from './ui/MdiIcon.vue';
import UiButton from './ui/UiButton.vue';

/**
 * Blocks the app until the current disclaimer version has been accepted.
 * The accept button unlocks after scrolling to the end.
 */
const readToEnd = ref(false);
const scroller = ref<HTMLElement | null>(null);

function check() {
  const el = scroller.value;
  if (!el) return;
  // a short screen may show everything without scrolling
  if (el.scrollTop + el.clientHeight >= el.scrollHeight - 40) readToEnd.value = true;
}

const accept = () => setSettings({ acceptedDisclaimerVersion: DISCLAIMER_VERSION });

onMounted(() => nextTick(check));
watch(scroller, () => nextTick(check));
</script>

<template>
  <div v-if="!settingsLoaded" class="loading"><span class="spinner" /></div>
  <slot v-else-if="settings.acceptedDisclaimerVersion >= DISCLAIMER_VERSION" />
  <div v-else class="gate">
    <div class="title-row">
      <MdiIcon name="alert-outline" :size="28" color="var(--ch-accent)" />
      <h1>{{ DISCLAIMER_TITLE }}</h1>
    </div>
    <div ref="scroller" class="scroll" data-testid="disclaimer-scroll" @scroll.passive="check">
      <DisclaimerContent />
    </div>
    <UiButton
      class="accept"
      :title="readToEnd ? DISCLAIMER_ACCEPT : 'Scroll to the end to continue'"
      :icon="readToEnd ? 'check' : 'chevron-double-down'"
      :disabled="!readToEnd"
      @click="accept"
    />
  </div>
</template>

<style scoped>
.loading {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--ch-bg);
}
.spinner {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  border: 3px solid var(--ch-brand);
  border-right-color: transparent;
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
.gate {
  position: fixed;
  inset: 0;
  display: flex;
  flex-direction: column;
  background: var(--ch-bg);
  padding-top: calc(env(safe-area-inset-top, 0px) + 12px);
  padding-bottom: calc(env(safe-area-inset-bottom, 0px) + 12px);
  z-index: 100;
}
.title-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 16px 8px;
}
h1 {
  font-size: 22px;
  font-weight: 800;
  margin: 0;
  flex: 1;
}
.scroll {
  flex: 1;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}
.accept {
  margin: 10px 16px 0;
}
</style>
