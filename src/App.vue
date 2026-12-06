<script setup lang="ts">
import { IonApp, IonRouterOutlet } from '@ionic/vue';
import DisclaimerGate from './components/DisclaimerGate.vue';
</script>

<template>
  <ion-app>
    <DisclaimerGate>
      <ion-router-outlet />
    </DisclaimerGate>
  </ion-app>
</template>
