// Shared fakes for the GPS page tests (gpsPage*.test.ts): Ionic's page hooks, the app's foreground/background
// events and the platform's location calls. Positions are made up (a public demo area).
import { defineComponent, h, onMounted } from 'vue';

export const fake = {
  allow: true,
  asked: 0,
  watches: 0,
  started: 0,
  onFix: null as null | ((f: any) => void),
  enter: [] as (() => void)[],
  leave: [] as (() => void)[],
  appState: [] as ((s: { isActive: boolean }) => void)[],
  copied: [] as string[],
  pushed: [] as string[],
};

export const ionicMock = () => ({
  onIonViewWillEnter: (f: () => void) => {
    fake.enter.push(f);
    onMounted(f);
  },
  onIonViewDidLeave: (f: () => void) => fake.leave.push(f),
  useIonRouter: () => ({ push: (p: string) => void fake.pushed.push(p) }),
});
export const appMock = () => ({
  App: {
    addListener: async (_: string, f: (s: { isActive: boolean }) => void) => {
      fake.appState.push(f);
      return { remove: async () => void fake.appState.splice(fake.appState.indexOf(f), 1) };
    },
  },
});
export const locationMock = () => ({
  ensureLocationPermission: async () => {
    fake.asked++;
    return fake.allow;
  },
  lastKnownFix: async () => null,
  watchFix: (onFix: (f: any) => void) => {
    fake.watches++;
    fake.started++;
    fake.onFix = onFix;
    return () => void fake.watches--;
  },
});
export const appPageMock = () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
});
export const shareMock = () => ({ copyText: async (t: string) => void fake.copied.push(t) });

export const fix = (o: Record<string, unknown> = {}) => ({
  lon: -108.45,
  lat: 33.3,
  accuracy: 8,
  altitude: null,
  altitudeAccuracy: null,
  heading: null,
  speed: null,
  time: Date.now(),
  ...o,
});
