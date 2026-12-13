/** Show a location another app sent us (tapped geo: / map link, shared or selected text) on the map. */
import { CapacitorHttp } from '@capacitor/core';
import type { Router } from 'vue-router';
import { showAlert, toast } from '../composables/dialogs';
import { formatCoord } from './geo';
import { mapBus } from './mapBus';
import { listenForIncoming } from './platform/incoming';
import { settings } from './settings';
import { findSharedLocation, type SharedLocation } from './sharedLocation';

/** Short links (maps.app.goo.gl/…) only say where they point once followed, which needs signal. */
async function followShortLink(url: string): Promise<SharedLocation | null> {
  const res = await CapacitorHttp.get({ url, connectTimeout: 10000, readTimeout: 10000 });
  const final = (res as { url?: string }).url;
  const found = final && final !== url ? findSharedLocation(final) : null;
  if (found?.kind === 'coord') return found;
  // some redirect pages carry the full link in the HTML instead
  const html = typeof res.data === 'string' ? res.data : '';
  const inner = html.match(/https:\/\/(?:www\.)?google\.com\/maps[^"'\s<>]+/)?.[0];
  return inner ? findSharedLocation(inner.replace(/&amp;/g, '&')) : null;
}

export async function showIncoming(text: string, router: Router) {
  let loc = findSharedLocation(text);
  if (loc?.kind === 'short') {
    try {
      loc = await followShortLink(loc.url);
    } catch {
      return showAlert('Needs signal', 'That is a short map link; it only shows where it points online. Try again with signal, or share the coordinates instead.');
    }
  }
  if (!loc || loc.kind === 'short') return toast('No coordinates found in what was shared');
  if (loc.kind === 'query') {
    await router.replace({ path: '/search', query: { q: loc.query } });
    return;
  }
  const [lon, lat] = loc.coord;
  await router.replace('/');
  mapBus.select(null);
  mapBus.setSearchPin({ coord: loc.coord, label: loc.label || formatCoord(lon, lat, settings.coordFormat) });
  mapBus.flyTo({ center: loc.coord, zoom: Math.max(mapBus.zoom, 16) }); // also ends following you
}

export function listenForSharedLocations(router: Router) {
  void listenForIncoming((text) => void showIncoming(text, router)).catch(() => {});
}
