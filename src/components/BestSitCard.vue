<script setup lang="ts">
/**
 * One best-sit card (Forecast > Best sits, and the unified UI): the whole card is one button that opens that sit.
 * Left: the rank circle, then the text column (the day and its two hours on one line, the property on "All
 * properties", how it compares with usual, the weather, "See this morning ›"). Right: the chance in its own column,
 * vertically centered, so the card stays short: the % big, a range ("about 15–43%") a little smaller, or, with no
 * reliable % yet, the reason ("More weeks needed") as small text on two short lines at most. Never on its own line.
 *
 * chevron: the B look, no "See … ›" button (kept for screen readers) and a › at the far right instead.
 */
const props = withDefaults(
  defineProps<{
    rank: number;
    day: string;
    time: string;
    where?: string | null;
    odds?: string | null;
    weather?: string | null;
    see: string;
    /** the server's own, calibrated % (1-99), or null while it has none it trusts */
    pct: number | null;
    /** a range around it, when the server sends one (pct_low, pct_high) */
    pctLow?: number | null;
    pctHigh?: number | null;
    /** why there's no %: "Checking…", "More weeks needed", "Not reliable yet" */
    reason?: string;
    chevron?: boolean;
  }>(),
  { where: null, odds: null, weather: null, pctLow: null, pctHigh: null, reason: 'More weeks needed', chevron: false },
);
defineEmits<{ select: [] }>();
const range = () =>
  props.pct !== null && typeof props.pctLow === 'number' && typeof props.pctHigh === 'number' && props.pctLow < props.pctHigh;
</script>

<template>
  <button type="button" class="win" data-test="win" @click="$emit('select')">
    <span class="rank">{{ rank }}</span>
    <span class="win-body">
      <!-- the day and the two hours on one line (each part kept whole, so a narrow phone wraps at the " · ") -->
      <span class="win-when"><span class="win-day">{{ day }}</span> · <span class="win-time">{{ time }}</span></span>
      <span v-if="where" class="muted small win-where">{{ where }}</span>
      <span v-if="odds" class="win-odds" data-test="win-odds">{{ odds }}</span>
      <span v-else-if="pct !== null" class="win-odds" data-test="win-odds">chance of a visit</span>
      <span v-if="weather" class="muted small" data-test="win-wx">{{ weather }}</span>
      <span :class="['win-see', { 'sr-only': chevron }]" data-test="win-see">{{ see }}</span>
    </span>
    <span class="win-chance" data-test="win-chance">
      <b v-if="pct !== null && range()" class="win-pct win-range" data-test="win-p"><span class="about">about</span>{{ pctLow }}–{{ pctHigh }}%</b>
      <b v-else-if="pct !== null" class="win-pct" data-test="win-p">{{ pct }}%</b>
      <b v-else class="win-nodata" data-test="win-nodata">{{ reason }}</b>
      <span class="sr-only">{{ pct !== null ? ' chance of a visit' : ' for a percentage' }}</span>
    </span>
    <span v-if="chevron" class="win-go" aria-hidden="true">›</span>
  </button>
</template>

<style scoped>
.win {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 12px 14px;
  border: 0;
  border-bottom: 1px solid var(--ch-line);
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
/* a press shows, the keyboard ring shows */
.win:active {
  background: var(--ch-soft);
}
.win:focus-visible {
  outline: 3px solid var(--ch-brand-ink);
  outline-offset: -3px;
}
.rank {
  flex: none;
  width: 24px;
  height: 24px;
  border-radius: 12px;
  background: var(--ch-brand);
  color: #fff;
  font-size: 13px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
}
.win-body {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere; /* a long name without spaces wraps, never under the chance */
}
.win-body > span {
  display: block;
}
.win-when {
  font-size: 15px;
  font-weight: 600;
}
.win-when > span {
  white-space: nowrap;
}
.win-time {
  font-weight: 400;
  color: var(--ch-sub);
}
.small {
  font-size: 12px;
}
.win-odds {
  font-size: 14px;
  font-weight: 600;
  color: var(--ch-brand-ink);
}
/* the card's link: what a tap does ("See this morning ›") */
.win-body > .win-see {
  display: inline-block;
  margin-top: 8px; /* never touching the text above it */
  padding: 4px 10px;
  border-radius: 6px;
  background: var(--ch-brand);
  color: #fff;
  font-size: 14px;
  font-weight: 700;
}
/* the chance: the card's headline number, in its own column on the right, vertically centered */
.win-chance {
  flex: none;
  align-self: center;
  max-width: 80px;
  text-align: right;
}
.win-chance > b {
  display: block;
}
.win-pct {
  font-size: 30px;
  font-weight: 800;
  line-height: 1.05;
  font-variant-numeric: tabular-nums;
  color: var(--ch-brand-ink);
}
/* a range: "about" small on top, the range a little smaller than a single % so it fits at 320 px */
.win-pct.win-range {
  font-size: 20px;
  white-space: nowrap;
}
.win-range .about {
  display: block;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.2;
  color: var(--ch-sub);
}
.win-nodata {
  max-width: 6.2em; /* small, two short lines ("More weeks / needed"), never a headline */
  margin-left: auto;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.25;
  color: var(--ch-sub);
}
.sr-only,
.win-body > .win-see.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
/* B: a › at the far right says the whole card opens the sit */
.win-go {
  flex: none;
  align-self: center;
  font-size: 26px;
  line-height: 1;
  color: var(--ch-sub);
}
@media (max-width: 360px) {
  .win {
    gap: 8px;
    padding: 10px;
  }
  .win-pct {
    font-size: 28px;
  }
  .win-pct.win-range {
    font-size: 18px;
  }
  .win-odds {
    font-size: 13px;
  }
  .win-body > .win-see {
    font-size: 13px;
  }
}
</style>
