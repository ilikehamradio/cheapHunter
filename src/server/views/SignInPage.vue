<script setup lang="ts">
/**
 * Sign in to this server: paste the access key, a pairing code (Settings → Connect your phone → Add another device),
 * or the message someone sent with a share key. One box, one button: the server says which kind it was.
 */
import { IonContent, IonPage, useIonRouter } from '@ionic/vue';
import { onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import UiButton from '../../components/ui/UiButton.vue';
import { SIGNIN_EMPTY } from '../../lib/chf/client';
import { signIn } from '../host';

const route = useRoute();
const router = useIonRouter();
const text = ref('');
const busy = ref(false);
const error = ref('');
const notice = ref('');

onMounted(() => {
  try {
    notice.value = sessionStorage.getItem('chf-next-msg') ?? '';
    sessionStorage.removeItem('chf-next-msg');
  } catch {
    // private mode
  }
});

async function go() {
  if (busy.value) return;
  if (!text.value.trim()) {
    error.value = SIGNIN_EMPTY;
    return;
  }
  busy.value = true;
  error.value = '';
  try {
    const r = await signIn(text.value);
    if (r.kind === 'error') {
      error.value = r.message;
      return;
    }
    text.value = '';
    const next = typeof route.query.next === 'string' && route.query.next.startsWith('/') && !route.query.next.startsWith('//') ? route.query.next : '/forecast';
    router.navigate(next, 'root', 'replace');
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <ion-page>
    <ion-content>
      <main class="signin">
        <h1>CheapHunter Forecast</h1>
        <p v-if="notice" class="notice" role="status" data-test="signin-notice">{{ notice }}</p>
        <label for="key" class="lbl">Your access key, pairing code, or the message someone sent you</label>
        <textarea
          id="key"
          v-model="text"
          rows="3"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          data-test="signin-key"
          :aria-invalid="!!error"
          :aria-describedby="error ? 'key-err' : undefined"
          @keydown.enter.exact.prevent="go"
        />
        <p v-if="error" id="key-err" class="err" role="alert" data-test="signin-error">{{ error }}</p>
        <UiButton title="Sign in" icon="key-outline" :loading="busy" data-test="signin-go" @click="go" />
        <details class="help">
          <summary>Where do I find it?</summary>
          <p>
            The owner's access key is shown when the server is set up, and with <code>chforecast pair</code> on the server. On a
            phone that's already signed in, open Settings → Connect your phone → Add another device for a one-time code.
          </p>
          <p>If someone shared their forecast with you, paste the whole message they sent. That key can only look, never change anything.</p>
        </details>
        <p class="old"><a href="/next/howto" data-test="signin-howto" @click.prevent="router.push('/howto')">How to: steps with pictures</a></p>
      </main>
    </ion-content>
  </ion-page>
</template>

<style scoped>
.signin {
  max-width: 480px;
  margin: 0 auto;
  padding: 32px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
h1 {
  font-size: 22px;
  margin: 0 0 8px;
}
.lbl {
  font-weight: 600;
}
textarea {
  font: inherit;
  font-size: 16px;
  padding: 12px;
  border-radius: 10px;
  border: 1px solid var(--ch-field);
  background: var(--ch-card);
  color: var(--ch-ink);
  min-height: 88px;
  resize: vertical;
}
.err {
  color: var(--ch-danger);
  margin: 0;
}
.notice {
  background: var(--ch-soft);
  padding: 12px;
  border-radius: 10px;
  margin: 0;
}
.help summary {
  min-height: 44px;
  display: flex;
  align-items: center;
  cursor: pointer;
  color: var(--ch-brand-ink);
}
.help p {
  color: var(--ch-sub);
}
.old a {
  display: inline-block;
  padding: 8px 0;
  color: var(--ch-brand-ink);
}
</style>
