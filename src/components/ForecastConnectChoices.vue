<script setup lang="ts">
import ForecastSetupGuideLink from './ForecastSetupGuideLink.vue';
import MdiIcon from './ui/MdiIcon.vue';

/**
 * "How do you want to connect?": one question, three big choices. The words match the forecast server's own steps
 * ("tap Forecast, then Scan the code / Someone sent me a key / Type the address"), so keep them in step with it.
 */
export type ConnectWay = 'scan' | 'paste' | 'type';

defineProps<{ question?: string }>();
defineEmits<{ pick: [way: ConnectWay] }>();

const WAYS: { way: ConnectWay; icon: string; title: string; sub: string }[] = [
  { way: 'scan', icon: 'qrcode-scan', title: 'Scan the code', sub: "On your server's screen, or a photo of it" },
  { way: 'paste', icon: 'message-text-outline', title: 'Someone sent me a key', sub: 'Paste the whole message' },
  { way: 'type', icon: 'keyboard-outline', title: 'Type the address', sub: 'For people who set up their own server' },
];
</script>

<template>
  <div class="connect" data-test="connect-choices">
    <h2 class="q">{{ question ?? 'How do you want to connect?' }}</h2>
    <button
      v-for="(w, i) in WAYS"
      :key="w.way"
      type="button"
      class="way"
      :class="{ first: i === 0 }"
      :data-test="`connect-${w.way}`"
      @click="$emit('pick', w.way)"
    >
      <MdiIcon :name="w.icon" :size="28" />
      <span class="words">
        <span class="title">{{ w.title }}</span>
        <span class="sub">{{ w.sub }}</span>
      </span>
    </button>
    <details class="what" data-test="what-is-a-forecast-server">
      <summary>What is a forecast server?</summary>
      <p>
        CheapHunter Forecast is a free server you run yourself, at home or on your own computer, for your trail cameras. It reads your photos
        and the weather and shows the best times to sit, by animal. Cheap Hunter shows its forecast here.
      </p>
      <p>
        Your own server: open its web page and tap <b>Connect your phone</b> to see the code. A hunting buddy's server: they send you a
        read-only key. A new server first shows a setup link: scan or paste it here and Cheap Hunter opens it in your browser.
      </p>
      <ForecastSetupGuideLink />
    </details>
  </div>
</template>

<style scoped>
.connect {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 4px 14px 12px;
  text-align: left;
  width: 100%;
  box-sizing: border-box;
}
.q {
  margin: 8px 0 2px;
  font-size: 19px;
  font-weight: 700;
  line-height: 1.25;
}
.way {
  display: flex;
  align-items: center;
  gap: 14px;
  width: 100%;
  min-height: 64px;
  padding: 12px 14px;
  border: 0;
  border-radius: 12px;
  background: var(--ch-control);
  color: var(--ch-ink);
  font-family: inherit;
  text-align: left;
}
.way.first {
  background: var(--ch-brand);
  color: #fff;
}
.way:active {
  opacity: 0.8;
}
.words {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.title {
  font-size: 17px;
  font-weight: 700;
  line-height: 1.25;
}
.sub {
  font-size: 14px;
  line-height: 1.3;
  opacity: 0.9;
}
.what summary {
  min-height: 44px;
  display: flex;
  align-items: center;
  font-weight: 600;
  color: var(--ch-brand-ink);
}
.what p,
.what :deep(.setup-guide) {
  margin: 6px 0;
  font-size: 14px;
  line-height: 1.4;
}
</style>
