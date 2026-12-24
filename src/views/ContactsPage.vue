<script setup lang="ts">
import { onIonViewWillEnter } from '@ionic/vue';
import { computed, ref } from 'vue';
import AppPage from '../components/ui/AppPage.vue';
import UiChip from '../components/ui/UiChip.vue';
import UiEmpty from '../components/ui/UiEmpty.vue';
import { useNav } from '../composables/nav';
import { CONTACT_STATUSES, listContacts } from '../lib/markups';
import { formatAcres } from '../lib/geo';

type Item = Awaited<ReturnType<typeof listContacts>>[number];
const { push } = useNav();
const items = ref<Item[]>([]);
const filter = ref<string | null>(null);
onIonViewWillEnter(async () => (items.value = await listContacts()));
const shown = computed(() => (filter.value ? items.value.filter((i) => i.status === filter.value) : items.value));
const statusOf = (i: Item) => CONTACT_STATUSES.find((c) => c.id === i.status) ?? CONTACT_STATUSES[0];
</script>

<template>
  <AppPage title="Landowner Contacts">
    <div class="chips" style="padding: 16px">
      <UiChip :label="`All (${items.length})`" :active="!filter" @click="filter = null" />
      <UiChip
        v-for="c in CONTACT_STATUSES.filter((c) => items.some((i) => i.status === c.id))"
        :key="c.id"
        :label="c.label"
        :color="c.color"
        :active="filter === c.id"
        @click="filter = c.id"
      />
    </div>
    <UiEmpty
      v-if="!shown.length"
      icon="account-box-multiple-outline"
      title="No landowners tracked yet"
      body="Tap a parcel, open Details, and set a permission status to start your outreach list."
    />
    <div v-for="item in shown" :key="item.feature_key" class="row" @click="push(`/parcel/${encodeURIComponent(item.feature_key)}`)">
      <span class="dot" :style="{ background: statusOf(item).color }" />
      <div class="body">
        <div class="name">{{ item.owner || 'No name entered' }}</div>
        <div class="muted">{{ statusOf(item).label }}{{ item.acres ? ` · ${formatAcres(item.acres)}` : '' }}{{ item.county ? ` · ${item.county}` : '' }}</div>
        <div v-if="item.notes" class="muted one">{{ item.notes }}</div>
        <div v-if="item.docs" class="muted" style="color: var(--ch-brand-ink)">📎 {{ item.docs }} permission document{{ item.docs > 1 ? 's' : '' }}</div>
      </div>
      <span class="muted">{{ new Date(item.updated).toLocaleDateString() }}</span>
    </div>
  </AppPage>
</template>

<style scoped>
.row {
  display: flex;
  align-items: center;
  gap: 12px;
  background: var(--ch-card);
  padding: 12px 16px;
  border-bottom: 1px solid var(--ch-line);
}
.dot {
  width: 12px;
  height: 12px;
  border-radius: 6px;
  flex-shrink: 0;
}
.body {
  flex: 1;
  min-width: 0;
}
.name {
  font-size: 15px;
  font-weight: 600;
}
.one {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
