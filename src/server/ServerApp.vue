<script setup lang="ts">
/**
 * The server shell's frame. On a wide screen (992 px and up) a signed-in browser gets the main screens as a menu down
 * the left side of every screen; on a phone they are the bar at the bottom of the main screens (shims/AppPage.vue).
 */
import { IonApp, IonRouterOutlet } from '@ionic/vue';
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { forecastServer } from '../lib/forecastServer';
import ShellNav from './ShellNav.vue';

const route = useRoute();
// `menu`: open to anyone, with the menu for a signed-in browser (the how-tos)
const side = computed(() => !!forecastServer.pairing && (!route.meta.open || !!route.meta.menu));
</script>

<template>
  <ion-app :class="{ 'has-side': side }">
    <aside v-if="side" class="shell-side"><ShellNav side /></aside>
    <ion-router-outlet />
  </ion-app>
</template>
