import { getCurrentInstance } from 'vue';

/**
 * Whether this screen is the one showing. Ionic keeps the screens under it alive, and their Android back handlers with
 * them: one opened over a screen from outside (something shared from another app) must get Back itself. Call in setup.
 */
export function usePageShowing(): () => boolean {
  const me = getCurrentInstance();
  return () => {
    const el = me?.proxy?.$el as Element | undefined;
    return !el?.classList?.contains('ion-page-hidden');
  };
}
