<script setup lang="ts">
/** A small picture of one thing or animal in a photo: tap it to see the whole photo, large, with it outlined. */
import { openWholePhoto } from '../wholePhoto';

defineProps<{ /** The small picture's address. */ small: string; /** The whole photo's. */ whole: string; label: string }>();
</script>

<template>
  <button type="button" class="cropthumb" :aria-label="label" title="See the whole photo" @click="openWholePhoto(small, whole)">
    <img :src="small" alt="" loading="lazy" />
  </button>
</template>

<style scoped>
.cropthumb {
  flex: none;
  width: 64px;
  height: 64px;
  padding: 0;
  border: 0;
  border-radius: 8px;
  overflow: hidden;
  background: var(--ch-control);
  cursor: zoom-in;
}
.cropthumb:focus-visible {
  outline: 3px solid var(--ch-brand);
  outline-offset: 2px;
}
.cropthumb img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>
