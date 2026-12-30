import { createRouter, createWebHistory } from '@ionic/vue-router';
import type { RouteRecordRaw } from 'vue-router';
import { guardUnsaved } from '../composables/unsaved';
import { forecastServer } from '../lib/forecastServer';
import { hashRoute } from './nav';

/**
 * The server shell's screens. The forecast screens are the phone app's own views at the same paths, so their links to
 * each other work unchanged. /forecast/pair (pairing a phone) means "this sign-in" here.
 */
export const routes: RouteRecordRaw[] = [
  { path: '/', redirect: '/forecast' },
  { path: '/signin', component: () => import('./views/SignInPage.vue'), meta: { open: true } },
  { path: '/forecast', component: () => import('../views/ForecastPage.vue') },
  { path: '/forecast/season', component: () => import('../views/ForecastSeasonPage.vue') },
  { path: '/forecast/gallery', component: () => import('../views/ForecastGalleryPage.vue') },
  { path: '/forecast/check', component: () => import('../views/ForecastCheckPage.vue'), meta: { admin: true } },
  { path: '/forecast/activity', component: () => import('../views/ForecastActivityPage.vue'), meta: { admin: true } },
  { path: '/forecast/share', component: () => import('../views/ForecastSharePage.vue') },
  { path: '/forecast/upload', component: () => import('../views/ForecastUploadPage.vue') },
  // one screen for all of it here: the phone app's own Photos & storage only shows, this one changes it too
  { path: '/forecast/storage', redirect: '/settings/photos' },
  { path: '/forecast/pair', redirect: '/account' },
  { path: '/patterns', component: () => import('./views/PatternsPage.vue') },
  { path: '/photos', component: () => import('./views/PhotosPage.vue') },
  { path: '/account', component: () => import('./views/AccountPage.vue') },
  { path: '/settings', redirect: '/account' },
  { path: '/settings/status', component: () => import('./views/StatusPage.vue'), meta: { admin: true } },
  { path: '/settings/animals', component: () => import('./views/AnimalsPage.vue'), meta: { admin: true } },
  { path: '/settings/advanced', component: () => import('./views/AdvancedPage.vue'), meta: { admin: true } },
  { path: '/settings/phone', component: () => import('./views/ConnectPage.vue'), meta: { admin: true } },
  { path: '/settings/cameras', component: () => import('./views/PlacesPage.vue'), meta: { admin: true } },
  { path: '/settings/location', component: () => import('./views/LocationPage.vue'), meta: { admin: true } },
  { path: '/settings/sharing', component: () => import('./views/SharingPage.vue'), meta: { admin: true } },
  { path: '/settings/backup', component: () => import('./views/BackupPage.vue'), meta: { admin: true } },
  { path: '/settings/merge', component: () => import('./views/MergePage.vue'), meta: { admin: true } },
  { path: '/settings/photos', component: () => import('./views/PhotoSettingsPage.vue'), meta: { admin: true } },
  { path: '/settings/photos/add', component: () => import('./views/PhotoAddPage.vue'), meta: { admin: true } },
  { path: '/settings/photos/folders', component: () => import('./views/FoldersPage.vue'), meta: { admin: true } },
  { path: '/settings/models', component: () => import('./views/ModelsPage.vue'), meta: { admin: true } },
  { path: '/settings/models/species', component: () => import('./views/SpeciesModelPage.vue'), meta: { admin: true } },
  { path: '/settings/sync', component: () => import('./views/SyncPage.vue'), meta: { admin: true } },
  { path: '/setup', component: () => import('./views/SetupPage.vue'), meta: { open: true } },
  { path: '/teach', component: () => import('./views/TeachPage.vue'), meta: { admin: true } },
  { path: '/how-it-works', component: () => import('./views/MethodPage.vue') },
  { path: '/howto', component: () => import('./views/HowToPage.vue'), meta: { open: true, menu: true } },
  { path: '/howto/:slug', component: () => import('./views/HowToPage.vue'), meta: { open: true, menu: true } },
  { path: '/:pathMatch(.*)*', redirect: '/forecast' },
];

export const router = createRouter({ history: createWebHistory(import.meta.env.BASE_URL), routes });

/** A server with no owner yet: every address opens first-run setup until it has one (the setup screen clears this). */
export const setupGate = { needed: false };

/** Nothing but the sign-in screen until this browser is signed in (the server refuses the data anyway). */
router.beforeEach((to) => {
  if (setupGate.needed && to.path !== '/setup') return { path: '/setup', query: typeof to.query.code === 'string' ? { code: to.query.code } : {} };
  // an address in the # form ("#settings/location", as the phone app opens it): that screen
  const moved = to.path === '/forecast' && to.hash ? hashRoute(to.hash) : null;
  if (moved && moved !== to.path) return { path: moved, query: to.query, hash: '' };
  // "howto#pair-your-phone": that how-to
  if (to.path === '/howto' && /^#[a-z0-9-]{1,100}$/.test(to.hash)) return { path: `/howto/${to.hash.slice(1)}`, hash: '' };
  if (to.meta.open) return true;
  if (!forecastServer.pairing) return { path: '/signin', query: to.fullPath !== '/forecast' ? { to: to.fullPath } : {} };
  // owner-only screens: a guest goes back to This week (the server refuses their data anyway)
  if (to.meta.admin && forecastServer.pairing.role !== 'admin') return { path: '/forecast' };
  return true;
});

guardUnsaved(router);
