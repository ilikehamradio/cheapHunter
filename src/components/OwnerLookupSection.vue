<script setup lang="ts">
import { computed } from 'vue';
import type { FeatureRow } from '../lib/db';
import { buildLookups, parseMailing, parseOwner } from '../lib/ownerLookup';
import { recordLink } from '../lib/records';
import { openUrl } from '../lib/platform/share';
import type { DataSource } from '../lib/sources';
import MdiIcon from './ui/MdiIcon.vue';
import UiSection from './ui/UiSection.vue';

/**
 * "Find phone & email" for a private parcel: the parsed owner name(s) plus one-tap
 * searches on public people-search / business-registry / county sites.
 */
const props = defineProps<{ f: FeatureRow; src: DataSource | null }>();
const owner = computed(() => parseOwner(props.f.owner, props.f.owner2, props.src?.ownerOrder));
const place = computed(() => parseMailing(props.f.mail));
const groups = computed(() =>
  buildLookups({
    owner: owner.value,
    place: place.value,
    propertyState: props.src && /^[A-Z]{2}$/.test(props.src.coverage) ? props.src.coverage : undefined,
    county: props.f.county,
    parcelNo: props.f.parcel_no,
    record: recordLink(props.f, props.src),
  }),
);
</script>

<template>
  <UiSection v-if="owner.people.length || owner.entity" title="Find phone & email">
    <p class="muted intro">
      {{
        owner.entity
          ? 'Owned by a business or trust — the state business registry lists its registered agent and officers.'
          : `Owner${owner.people.length > 1 ? 's' : ''}: ${owner.people.map((p) => p.full).join(' · ')}`
      }}
      <template v-if="place"><br />Mailing: {{ [place.city, place.state].filter(Boolean).join(', ') }} {{ place.zip }}</template>
    </p>
    <div v-for="g in groups" :key="g.title">
      <div class="group">{{ g.title }}</div>
      <button v-for="l in g.links" :key="l.url" class="link" @click="openUrl(l.url)">
        <MdiIcon :name="l.icon" :size="20" color="var(--ch-brand)" />
        <div class="lb">
          <div class="ll">{{ l.label }}</div>
          <div class="muted one">{{ l.sub }}</div>
        </div>
        <MdiIcon name="open-in-new" :size="16" color="var(--ch-sub)" />
      </button>
    </div>
    <p class="muted foot">
      Opens public lookup sites in your browser (needs signal). Phone numbers and emails aren’t in county records, so results vary — save what you find in the
      Permission tracker below and it stays on your phone offline.
    </p>
  </UiSection>
</template>

<style scoped>
.intro {
  padding: 12px 14px 4px;
  margin: 0;
}
.group {
  font-size: 12px;
  font-weight: 700;
  color: var(--ch-sub);
  text-transform: uppercase;
  padding: 12px 14px 4px;
}
.link {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 10px 14px;
  border: 0;
  border-bottom: 1px solid var(--ch-line);
  background: none;
  text-align: left;
  font-family: inherit;
  color: var(--ch-ink);
}
.link:active {
  background: var(--ch-soft);
}
.lb {
  flex: 1;
  min-width: 0;
}
.ll {
  font-size: 15px;
  font-weight: 600;
}
.one {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.foot {
  padding: 14px;
  margin: 0;
  font-size: 12px;
}
</style>
