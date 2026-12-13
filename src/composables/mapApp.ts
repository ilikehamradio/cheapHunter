import { Capacitor } from '@capacitor/core';
import { externalMapUrl, mapPlatform, type NavTarget } from '../lib/navigation';
import { openExternal } from '../lib/platform/share';
import { showAlert } from './dialogs';

/** Road directions in the phone's default map app (Waze, Organic Maps, Google Maps, …). */
export async function openInMapApp(target: NavTarget) {
  const url = externalMapUrl(target.coord, target.name, target.mode, mapPlatform(Capacitor.getPlatform()));
  try {
    await openExternal(url);
  } catch {
    await showAlert('No map app found', 'Install a map app (Organic Maps, OsmAnd, Waze, Google Maps…) to get road directions.');
  }
}
