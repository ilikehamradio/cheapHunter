import { useIonRouter } from '@ionic/vue';

/** Router helpers: `toMap()` closes everything and shows the map (like dismissTo('/')). */
export function useNav() {
  const router = useIonRouter();
  return {
    router,
    push: (path: string) => router.push(path),
    back: () => (router.canGoBack() ? router.back() : router.navigate('/', 'back', 'replace')),
    toMap: () => router.navigate('/', 'back', 'replace'),
  };
}
