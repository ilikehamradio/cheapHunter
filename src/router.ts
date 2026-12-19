import { createRouter, createWebHistory } from '@ionic/vue-router';
import type { RouteRecordRaw } from 'vue-router';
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
  { path: '/waypoints', redirect: '/spots' },
  { path: '/waypoint/:id', redirect: (to) => ({ path: `/spot/${to.params.id}`, query: to.query }) },
  { path: '/tracks', component: () => import('./views/TracksPage.vue') },
  { path: '/conditions', component: () => import('./views/ConditionsPage.vue') },
  { path: '/contacts', component: () => import('./views/ContactsPage.vue') },
  { path: '/sources', component: () => import('./views/SourcesPage.vue') },
  { path: '/more', component: () => import('./views/MorePage.vue') },
  { path: '/disclaimer', component: () => import('./views/DisclaimerPage.vue') },
  { path: '/licenses', component: () => import('./views/LicensesPage.vue') },
  { path: '/privacy', component: () => import('./views/PrivacyPage.vue') },
  { path: '/:pathMatch(.*)*', redirect: '/' },
];

export const router = createRouter({ history: createWebHistory(import.meta.env.BASE_URL), routes });
