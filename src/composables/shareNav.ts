import { useIonRouter } from '@ionic/vue';
import { useRouter } from 'vue-router';
import type { ShareNav } from '../lib/incomingLocation';

/** How something shared from another app moves between screens (lib/incomingLocation.ts). */
export function useShareNav(): ShareNav {
  const ion = useIonRouter();
  const router = useRouter();
  const path = () => router.currentRoute.value.path;
  return {
    path,
    push: (p) => router.push(p),
    replace: (p) => router.replace(p),
    toMap: async () => {
      if (path() === '/') return;
      // back to the first screen, the map, so that no screen left on the way (a spot just discarded, say) is under it
      // for Back to open again. The history says how many steps that is.
      const steps = Number(window.history.state?.position);
      if (Number.isInteger(steps) && steps > 0) {
        router.go(-steps);
        for (let n = 0; n < 20 && path() !== '/'; n++) await new Promise((r) => setTimeout(r, 50));
      }
      if (path() !== '/') ion.navigate('/', 'back', 'replace');
    },
  };
}
