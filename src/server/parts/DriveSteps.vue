<script setup lang="ts">
/** How to keep photos on a USB flash drive or hard drive: the steps, with the lines for how the drive is formatted. */
import { ref } from 'vue';
import { DRIVE_FORMATS, driveLines } from '../photos';

const fs = ref('exfat');
</script>

<template>
  <ol class="steps" data-test="drive-steps">
    <li>On any computer, rename the drive to <b>CHFPHOTOS</b>. Its photos stay: nothing is erased.</li>
    <li>Plug it into the server.</li>
    <li>
      Pick how the drive is formatted:
      <select v-model="fs" class="wide" aria-label="How the drive is formatted" data-test="drive-fs">
        <option v-for="f in DRIVE_FORMATS" :key="f.value" :value="f.value">{{ f.label }}</option>
      </select>
      Then add these lines to the server’s .env file (in Portainer: the stack’s environment variables):
      <pre class="env" data-test="drive-env">{{ driveLines(fs).join('\n') }}</pre>
    </li>
    <li>Restart the server (Portainer: update the stack).</li>
  </ol>
  <p class="hint">Not sure how it’s formatted? Windows: right-click the drive, then Properties. Mac: Disk Utility.</p>
</template>

<style scoped>
.steps {
  margin: 10px 0;
  padding-left: 22px;
  font-size: 14px;
}
.steps li {
  margin-bottom: 8px;
}
.wide {
  display: block;
  width: 100%;
  margin: 6px 0;
  padding: 9px 10px;
  border: 1px solid var(--ch-field);
  border-radius: 8px;
  background: var(--ch-control);
  color: var(--ch-ink);
  font: inherit;
}
.env {
  margin: 6px 0 0;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--ch-control);
  font-size: 13px;
  overflow-x: auto;
  user-select: all;
}
.hint {
  margin: 10px 0 0;
  font-size: 12px;
  color: var(--ch-sub);
}
</style>
