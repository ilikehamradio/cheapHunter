<script setup lang="ts">
/**
 * What can be done with a saved connection (an SFTP server, a NAS, a cloud sign-in, a share link): change it, pick another
 * folder, accept a share link's warning again, and (`removable`: nothing reads through it, or it can't be used any more)
 * remove it, which asks first. Used on its storage's row, or on its own row when no storage reads through it.
 */
import { useIonRouter } from '@ionic/vue';
import { ref } from 'vue';
import UiButton from '../../components/ui/UiButton.vue';
import type { Disclaimer, Remote } from '../photos';

defineProps<{ remote: Remote; disclaimer: Disclaimer | null; busy: string; removable?: boolean }>();
defineEmits<{ accept: []; remove: [] }>();
const router = useIonRouter();
const acceptOk = ref(false);
const asking = ref(false);
const CHANGE: Record<Remote['kind'], string> = { oauth: 'Sign in again', form: 'Change the connection', link: 'Change the link', other: '' };
</script>

<template>
  <div v-if="remote.needsAccept && disclaimer" class="ask" data-test="remote-accept">
    <p class="bad">This share link is paused: its warning changed or was never accepted, so no photos are read from it.</p>
    <p class="wt">{{ disclaimer.title }}</p>
    <ul class="points"><li v-for="p in disclaimer.points" :key="p">{{ p }}</li></ul>
    <label class="yes"><input v-model="acceptOk" type="checkbox" data-test="remote-accept-box" /><span>{{ disclaimer.accept }}</span></label>
    <div class="btns">
      <UiButton title="Accept" :disabled="!acceptOk" :loading="busy === `acc:${remote.name}`" data-test="remote-accept-go" @click="$emit('accept')" />
    </div>
  </div>
  <div v-if="asking && removable" class="ask">
    <p>Remove the connection “{{ remote.label }}”? Its saved password or sign-in is deleted from this server.</p>
    <div class="btns">
      <UiButton title="Remove it" kind="danger" :loading="busy === `rmc:${remote.name}`" data-test="remote-remove-yes" @click="$emit('remove')" />
      <UiButton title="Cancel" kind="ghost" @click="asking = false" />
    </div>
  </div>
  <div v-else class="btns">
    <UiButton v-if="remote.kind !== 'other'" :title="CHANGE[remote.kind]" kind="secondary" icon="key-outline" data-test="remote-change" @click="router.push(`/settings/photos/add?change=${encodeURIComponent(remote.name)}`)" />
    <UiButton v-if="remote.connected && !(remote.kind === 'other' && remote.problem)" title="Choose a folder" kind="secondary" icon="folder-outline" data-test="remote-folder" @click="router.push(`/settings/photos/add?connection=${encodeURIComponent(remote.name)}`)" />
    <UiButton v-if="removable" title="Remove" kind="ghost" data-test="remote-remove" @click="asking = true" />
  </div>
  <p v-if="remote.problem" class="bad">{{ remote.problem }}</p>
  <p v-if="remote.kind === 'oauth'" class="hint" data-test="remote-app">{{ remote.ownApp ? 'Signed in with your own sign-in app.' : 'Signed in with the standard sign-in app.' }}</p>
  <p v-else-if="remote.kind === 'other'" class="hint">To change this one, remove it and add it again.</p>
</template>

<style scoped>
.btns {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.ask {
  margin-bottom: 12px;
}
.ask p {
  margin: 10px 0;
  font-size: 14px;
}
.wt {
  font-weight: 600;
}
.points {
  margin: 0 0 10px;
  padding-left: 20px;
  font-size: 13px;
  color: var(--ch-sub);
}
.yes {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  margin: 0 0 10px;
  font-size: 14px;
}
.yes input {
  margin-top: 3px;
}
.bad {
  margin: 10px 0 0;
  font-size: 14px;
  color: var(--ch-danger);
}
.hint {
  margin: 10px 0 0;
  font-size: 12px;
  color: var(--ch-sub);
}
</style>
