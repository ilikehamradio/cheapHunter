<script setup lang="ts">
import { ref, watch } from 'vue';
import { useBackCloses } from '../composables/backCloses';

defineProps<{ title: string; inline?: boolean }>();
const open = defineModel<boolean>({ required: true });
const panel = ref<HTMLDialogElement>();
const close = () => { open.value = false; };
useBackCloses(open, close, 180);
watch(open, (show) => show ? panel.value?.showModal() : panel.value?.close());
</script>

<template>
  <slot v-if="inline" />
  <dialog v-else ref="panel" :aria-label="title" @cancel.prevent="close" @click.self="close">
    <section>
      <header>{{ title }}<button aria-label="Close" @click="close">✕</button></header>
      <slot />
    </section>
  </dialog>
</template>

<style scoped>
dialog {
  position: fixed;
  margin: 0;
  inset: calc(env(safe-area-inset-top, 0px) + 8px) max(12px, env(safe-area-inset-right)) auto auto;
  max-width: calc(100vw - 24px - env(safe-area-inset-left) - env(safe-area-inset-right));
  max-height: calc(100% - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom));
  width: 290px;
  padding: 0;
  border: none;
  border-radius: 14px;
  color: var(--ch-ink);
  background: var(--ch-card);
  overscroll-behavior: contain;
}
dialog::backdrop { background: #0003; }
section { padding: 4px 14px 14px; }
header { display: flex; align-items: center; justify-content: space-between; font-weight: bold; }
button { min-width: 44px; min-height: 44px; color: inherit; background: transparent; }
</style>
