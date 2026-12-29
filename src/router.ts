import { createRouter, createWebHistory } from '@ionic/vue-router';
import type { RouteRecordRaw } from 'vue-router';
import { guardUnsaved } from './composables/unsaved';
import MapPage from './views/MapPage.vue';

const routes: RouteRecordRaw[] = [
  { path: '/', component: MapPage },
  { path: '/layers', component: () => import('./views/LayersPage.vue') },
  { path: '/search', component: () => import('./views/SearchPage.vue') },
  { path: '/downloads', component: () => import('./views/DownloadsPage.vue') },
  { path: '/parcel/:key', component: () => import('./views/ParcelPage.vue') },
  // spots (called waypoints in the code); the old paths still work
  { path: '/spots', component: () => import('./views/WaypointsPage.vue') },
  { path: '/spot/:id', component: () => import('./views/WaypointPage.vue') },
  // something shared from another app that can't be opened as it is: why, and what to do next
  { path: '/shared', component: () => import('./views/SharedPage.vue') },
  { path: '/waypoints', redirect: '/spots' },
  { path: '/waypoint/:id', redirect: (to) => ({ path: `/spot/${to.params.id}`, query: to.query }) },
  { path: '/tracks', component: () => import('./views/TracksPage.vue') },
  { path: '/areas', component: () => import('./views/AreasPage.vue') },
  { path: '/conditions', component: () => import('./views/ConditionsPage.vue') },
  { path: '/forecast', component: () => import('./views/ForecastPage.vue') },
  { path: '/forecast/pair', component: () => import('./views/ForecastPairPage.vue') },
  // Recent activity is the Season log's "Last 14 days" view now; the old path still works
  { path: '/forecast/activity', redirect: (to) => ({ path: '/forecast/season', query: { ...to.query, view: 'recent' } }) },
  { path: '/forecast/season', component: () => import('./views/ForecastSeasonPage.vue') },
  { path: '/forecast/gallery', component: () => import('./views/ForecastGalleryPage.vue') },
  { path: '/forecast/share', component: () => import('./views/ForecastSharePage.vue') },
  { path: '/forecast/storage', component: () => import('./views/ForecastStoragePage.vue') },
  { path: '/forecast/upload', component: () => import('./views/ForecastUploadPage.vue') },
  { path: '/contacts', component: () => import('./views/ContactsPage.vue') },
  { path: '/sources', component: () => import('./views/SourcesPage.vue') },
  { path: '/more', component: () => import('./views/MorePage.vue') },
  { path: '/disclaimer', component: () => import('./views/DisclaimerPage.vue') },
  { path: '/licenses', component: () => import('./views/LicensesPage.vue') },
  { path: '/privacy', component: () => import('./views/PrivacyPage.vue') },
  { path: '/gps', component: () => import('./views/GpsPage.vue') },
  { path: '/howto', component: () => import('./views/HowToPage.vue') },
  { path: '/howto/:slug', component: () => import('./views/HowToPage.vue') },
  { path: '/:pathMatch(.*)*', redirect: '/' },
];

export const router = createRouter({ history: createWebHistory(import.meta.env.BASE_URL), routes });

guardUnsaved(router);
