// What each key may look at (lib/shareAccess): the admin, a Standard and a Privileged share key, junk from a server.
import { describeShareKey, privilegedWords, shareKeyBody, tiersOf } from '../../src/lib/forecastServer';
import { normalizeWhoAmI } from '../../src/lib/chf/client';
import { PHOTOS_NOTICE } from '../../src/lib/serverPhotos';
import {
  cameraPlacesOf, canSavePhotos, canSeeGallery, canSeePatterns, canSeePeople, canSeePlaces, isPrivileged, photoNotice, SAVE_LINE, SAVE_NOTICE,
} from '../../src/lib/shareAccess';
import { tabsFor } from '../../src/server/nav';
import { SERVER_SAVE_LINE, SERVER_SAVE_NOTICE, SERVER_TIERS } from '../fixtures/shareTiers';

const key = (tier: string | undefined, scopes: unknown, role = 'share') => ({ url: 'https://forecast.example.com', token: 't', role, tier, scopes, pairedAt: 1 }) as any;
const can = (p: any) => [canSeeGallery(p), canSavePhotos(p), canSeePatterns(p), canSeePlaces(p), canSeePeople(p)];

test('the admin sees everything; its camera places are in Settings', () => {
  expect(can(key(undefined, undefined, 'admin'))).toEqual([true, true, true, false, true]);
  expect(photoNotice(key(undefined, undefined, 'admin'))).toBe('');
});
test('a Standard key: patterns with the season log, never the Gallery', () => {
  expect(can(key(undefined, ['forecast', 'activity', 'photos']))).toEqual([false, false, true, false, false]);
  expect(can(key('standard', ['forecast']))).toEqual([false, false, false, false, false]);
  expect(photoNotice(key('standard', ['activity', 'photos']))).toBe(PHOTOS_NOTICE);
  expect(photoNotice(key('standard', ['activity']))).toBe('');
});
test('a Privileged key: only what the owner checked, each on its own', () => {
  const all = ['forecast', 'activity', 'photos', 'gallery', 'save', 'patterns', 'places', 'people'];
  expect(can(key('privileged', all))).toEqual([true, true, true, true, true]);
  expect(can(key('privileged', all.filter((s) => s !== 'gallery')))).toEqual([false, false, true, true, true]);
  expect(can(key('privileged', all.filter((s) => s !== 'save')))).toEqual([true, false, true, true, true]);
  expect(can(key('privileged', all.filter((s) => s !== 'patterns')))).toEqual([true, true, false, true, true]);
  expect(can(key('privileged', all.filter((s) => s !== 'places')))).toEqual([true, true, true, false, true]);
  expect(can(key('privileged', all.filter((s) => s !== 'people')))).toEqual([true, true, true, true, false]);
  expect(photoNotice(key('privileged', all))).toBe(SAVE_NOTICE);
  expect(photoNotice(key('privileged', ['gallery']))).toBe(PHOTOS_NOTICE);
});
test('junk is never more than nothing', () => {
  for (const s of [undefined, null, 'gallery', { gallery: true }, [7, null]]) expect(can(key('privileged', s))).toEqual([false, false, false, false, false]);
  expect(isPrivileged(key('Privileged', []))).toBe(false);
  expect(isPrivileged(key('privileged', [], 'admin'))).toBe(false);
  expect(can(null)).toEqual([false, false, false, false, false]);
});
test('whoami: the tier is kept for a share key only, and only the exact word', () => {
  expect(normalizeWhoAmI({ role: 'share', tier: 'privileged', scopes: ['gallery'] }).tier).toBe('privileged');
  for (const tier of ['admin', 'PRIVILEGED', 1, null, undefined]) expect(normalizeWhoAmI({ role: 'share', tier }).tier).toBeUndefined();
  expect(normalizeWhoAmI({ role: 'admin', tier: 'privileged' }).tier).toBeUndefined();
});
test("the notices are the server's, word for word", () => {
  expect(SAVE_NOTICE).toBe(SERVER_SAVE_NOTICE);
  expect(SAVE_LINE).toBe(SERVER_SAVE_LINE);
});
test('each main screen by itself: the log without Patterns, the Gallery without the log', () => {
  expect(tabsFor(true, false, false).map((t) => t.path)).toEqual(['/forecast', '/forecast/season', '/account']);
  expect(tabsFor(true, true, false).map((t) => t.path)).toContain('/patterns');
  expect(tabsFor(false, false, true).map((t) => t.path)).toEqual(['/forecast', '/forecast/gallery', '/account']);
});
test('camera places: whole or none, junk left out', () => {
  expect(cameraPlacesOf(null)).toEqual([]);
  const got = cameraPlacesOf([
    { name: 'West Fork', cameras: [{ camera: 'a', name: 'Saddle', lat: 33.3, lon: -108.45, facing: 90, fov: 40 }, { camera: 'b', lat: 95, lon: 1, facing: 'NE' }, null, { name: 'x' }] },
    'junk',
  ]);
  expect(got).toEqual([
    { camera: 'a', name: 'Saddle', property: 'West Fork', lat: 33.3, lon: -108.45, facing: 90, fov: 40 },
    { camera: 'b', name: 'b', property: 'West Fork', lat: null, lon: null, facing: null, fov: null },
  ]);
});
test('tiersOf: an older or damaged server offers no choice', () => {
  expect(tiersOf(SERVER_TIERS)!.privileged.items.map((i) => i.id)).toEqual(['forecast', 'activity', 'photos', 'gallery', 'save', 'patterns', 'places', 'people']);
  expect(tiersOf({ ...SERVER_TIERS, privileged_accepted: { version: 1, at: '2026-12-28T08:00:00' } })!.accepted).toBe(true);
  for (const r of [null, {}, { ...SERVER_TIERS, privileged_note: null }, { ...SERVER_TIERS, tiers: 'x' }, { ...SERVER_TIERS, tiers: [SERVER_TIERS.tiers[0]] }]) expect(tiersOf(r)).toBeNull();
});
test('the words for a Privileged key, and what is sent', () => {
  expect(privilegedWords(['forecast', 'activity', 'photos', 'gallery', 'save', 'patterns', 'places'])).toBe('Everything except photos with people or vehicles');
  expect(describeShareKey({ tier: 'privileged', scopes: ['gallery', 'forecast'], properties: null, cameras: null })).toBe('Forecast, Gallery · all my places');
  expect(() => shareKeyBody({ label: 'A', tier: 'privileged', scopes: [], properties: null, cameras: null })).toThrow(/at least one thing/);
  expect(shareKeyBody({ label: 'A', tier: 'privileged', relation: '  Family ', scopes: ['gallery'], properties: [2], cameras: [], privileged_ack: { accept: true, version: 1 } })).toEqual({
    label: 'A', tier: 'privileged', relation: 'Family', scopes: ['gallery'], properties: [2], cameras: null, privileged_ack: { accept: true, version: 1 },
  });
  // an older server never gets the new fields
  expect(shareKeyBody({ label: 'A', scopes: ['forecast'], properties: null, cameras: null })).toEqual({ label: 'A', scopes: ['forecast'], properties: null, cameras: null });
});
