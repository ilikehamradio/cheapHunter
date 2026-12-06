<script setup lang="ts">
import { DISCLAIMER_SECTIONS } from '../lib/legal';
</script>

<template>
  <div class="content">
    <div v-for="s in DISCLAIMER_SECTIONS" :key="s.heading" class="section">
      <h3>{{ s.heading }}</h3>
      <p>{{ s.body }}</p>
    </div>
    <p class="license">Cheap Hunter is licensed under the GNU General Public License v3 or later.</p>
  </div>
</template>

<style scoped>
.content {
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}
h3 {
  font-size: 16px;
  font-weight: 800;
  margin: 0 0 4px;
}
p {
  font-size: 15px;
  line-height: 22px;
  margin: 0;
}
.license {
  font-size: 13px;
  color: var(--ch-sub);
  margin-top: 4px;
}
</style>
