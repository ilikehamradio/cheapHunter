/**
 * What other apps share to Cheap Hunter (Android): a place (a tapped geo: or map link, shared text) opens Add a spot
 * with its coordinates filled in; selected text ("Cheap Hunter map") opens the map; photos go to Upload photos. What
 * can't be opened gets a screen that says why and what to do next (views/SharedPage.vue). Nothing is saved or
 * uploaded here.
 */
import { CapacitorHttp } from '@capacitor/core';
import { reactive } from 'vue';
import { toast } from '../composables/dialogs';
import { formatCoord } from './geo';
import { mapBus } from './mapBus';
import type { Incoming } from './platform/incoming';
import { settings } from './settings';
import { receivePhotos } from './sharedPhotos';
import { findSharedLocation, sharedName, type SharedLocation } from './sharedLocation';
import { settleSpotEditors, spotEditorsOpen } from './spotEdits';

export type ShareNav = {
  /** The path showing now. */
  path(): string;
  push(path: string): Promise<unknown>;
  replace(path: string): Promise<unknown>;
  /** Closes every screen and shows the map. */
  toMap(): Promise<unknown>;
};

/**
 * What the "Shared with Cheap Hunter" screen shows. finding: following a short link; signal: that needs signal;
 * nowhere: the short link points to no place; link: a link to something else (a photo in a trail-camera app);
 * none: text with no place in it; empty: a share with nothing in it.
 */
export type SharedProblem = 'finding' | 'signal' | 'nowhere' | 'link' | 'none' | 'empty';
type Short = { url: string; name: string | null; onMap: boolean };
export const shared = reactive<{ problem: SharedProblem; short: Short | null }>({ problem: 'empty', short: null });

const SHARED = '/shared';
const UPLOAD = '/forecast/upload';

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

/** The place on the map, with a pin and its card (Mark spot, Navigate…). Nothing is saved. */
export function pinOnMap(coord: [number, number], label: string | null) {
  mapBus.select(null);
  mapBus.setSearchPin({ coord, label: label || formatCoord(coord[0], coord[1], settings.coordFormat) });
  mapBus.flyTo({ center: coord, zoom: Math.max(mapBus.zoom, 16) }); // also ends following you
}

/** Add a spot with the coordinates (and the name, when the share has one) filled in; only Save saves it. */
export function sharedSpotPath([lon, lat]: [number, number], name: string | null): string {
  const q = new URLSearchParams({ lon: String(+lon.toFixed(7)), lat: String(+lat.toFixed(7)), from: 'share' });
  if (name) q.set('name', name);
  return `/spot/new?${q}`;
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function openPlace(coord: [number, number], name: string | null, onMap: boolean, nav: ShareNav): Promise<unknown> {
  if (onMap) {
    if (spotEditorsOpen() && !(await settleSpotEditors())) return kept();
    pinOnMap(coord, name);
    return nav.toMap();
  }
  if (spotEditorsOpen()) {
    // a spot is open: its unsaved changes are asked about first, and it closes, so the shared one starts clean
    if (!(await settleSpotEditors())) return kept();
    await nav.toMap();
    for (let n = 0; n < 40 && spotEditorsOpen(); n++) await pause(50);
  }
  const path = sharedSpotPath(coord, name);
  return nav.path() === SHARED ? nav.replace(path) : nav.push(path);
}
/** The user stayed with the spot they were editing. */
const kept = () => toast('The shared place wasn’t opened. Share it again when you’re done here.', 4000);

async function say(problem: SharedProblem, nav: ShareNav) {
  shared.problem = problem;
  if (nav.path() !== SHARED) await nav.push(SHARED);
}

/** Counts shares: an answer that comes after a newer share is dropped. */
let latest = 0;

/** Follow the short link shared last (again, from Try again). */
export async function findShort(nav: ShareNav): Promise<void> {
  const s = shared.short;
  if (!s) return say('none', nav);
  const me = latest;
  await say('finding', nav);
  let loc: SharedLocation | null;
  try {
    loc = await followShortLink(s.url);
  } catch {
    if (me === latest) shared.problem = 'signal';
    return;
  }
  // another share came, or Back was tapped while it looked: this one is over
  if (me !== latest || nav.path() !== SHARED) return;
  if (loc?.kind !== 'coord') {
    shared.problem = 'nowhere';
    return;
  }
  await openPlace(loc.coord, s.name ?? sharedName(loc.label), s.onMap, nav);
}

export async function openText(text: string, action: string, nav: ShareNav): Promise<void> {
  latest++;
  // "Cheap Hunter map" in the text-selection menu says map, so it opens the map
  const onMap = action.endsWith('.PROCESS_TEXT');
  const loc = findSharedLocation(text);
  if (loc?.kind === 'coord') return void (await openPlace(loc.coord, sharedName(loc.label, text), onMap, nav));
  if (loc?.kind === 'query') return void (await nav.push(`/search?${new URLSearchParams({ q: loc.query })}`));
  if (loc?.kind === 'short') {
    shared.short = { url: loc.url, name: sharedName(null, text), onMap };
    return findShort(nav);
  }
  return say(!text.trim() ? 'empty' : /\bhttps?:\/\//i.test(text) ? 'link' : 'none', nav);
}

/**
 * The screen a share from another app opened, while it's the one showing: Back there returns to that app
 * (composables/backLeaves.ts). Null once the user moved on to another screen, or went back.
 */
export const shareReturn: { path: string | null } = { path: null };

export async function openIncoming(i: Incoming, nav: ShareNav): Promise<void> {
  await openShare(i, nav);
  shareReturn.path = nav.path();
}

async function openShare(i: Incoming, nav: ShareNav): Promise<void> {
  if (i.kind === 'text') return openText(i.text, i.action, nav);
  latest++;
  if (!i.count && !i.refused && !i.tooMany) return say('empty', nav);
  void receivePhotos(i);
  // already there (photos picked, or an upload running): they're added, and nothing on the screen is lost
  if (nav.path() !== UPLOAD) await nav.push(UPLOAD);
}
