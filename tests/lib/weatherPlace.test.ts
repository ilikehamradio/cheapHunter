/** Where the Weather screen's weather is for (A8): never the built-in middle-of-the-country view while there's better. */
import { readFileSync } from 'node:fs';
import { DEFAULT_CENTER, weatherPlace, weatherPlaceLabel, mapCenterNow } from '../../src/lib/weatherPlace';

const GILA: [number, number] = [-108.45, 33.3];
const SAVED: [number, number] = [-108.5, 33.25];

test('the map has run: its center', () => {
  expect(weatherPlace({ center: GILA, bounds: [0, 0, 1, 1] }, SAVED, null)).toEqual({ coord: GILA, at: 'map' });
});
test('reopened on Weather (map not run yet): the last map place saved on the phone, not the built-in default', () => {
  expect(weatherPlace({ center: DEFAULT_CENTER, bounds: null }, SAVED, [-100, 40])).toEqual({ coord: SAVED, at: 'map' });
});
test('no saved place yet: the GPS fix', () => {
  expect(weatherPlace({ center: DEFAULT_CENTER, bounds: null }, DEFAULT_CENTER, GILA)).toEqual({ coord: GILA, at: 'gps' });
});
test('nothing at all: the default (the same place the map starts at)', () => {
  expect(weatherPlace({ center: DEFAULT_CENTER, bounds: null }, DEFAULT_CENTER, null).coord).toEqual(DEFAULT_CENTER);
});
test('says which place it is', () => {
  expect(weatherPlaceLabel({ coord: GILA, at: 'map' })).toBe('Weather at the map center · 33.30, -108.45');
  expect(weatherPlaceLabel({ coord: GILA, at: 'gps' })).toBe('Weather at your location · 33.30, -108.45');
});
test('the Weather screen picks the place on each visit and again once the map has run', () => {
  const page = readFileSync('src/views/ConditionsPage.vue', 'utf8');
  expect(page).not.toMatch(/const \[lon, lat\] = mapBus\.center/);
  expect(page).toContain('weatherPlace(mapBus, settings.lastCenter, gps.value?.coord)');
  expect(page).toMatch(/watch\(\s*\(\) => !!mapBus\.bounds/);
  expect(page).toContain('data-test="weather-place"');
});
test('the map and the settings start at the same default', async () => {
  const { mapBus } = await import('../../src/lib/mapBus');
  const { DEFAULT_SETTINGS } = await import('../../src/lib/settings');
  mapBus.reset();
  expect(mapBus.center).toEqual(DEFAULT_CENTER);
  expect(DEFAULT_SETTINGS.lastCenter).toEqual(DEFAULT_CENTER);
});

test('mapCenterNow: the map once it has run, else the saved place, never the middle of the country when a place is saved', () => {
  const saved: [number, number] = [-84.86, 36.08];
  expect(mapCenterNow({ center: GILA, bounds: [0, 0, 1, 1] }, saved)).toEqual(GILA); // the map has run
  expect(mapCenterNow({ center: DEFAULT_CENTER, bounds: null }, saved)).toEqual(saved); // reloaded on Spots
  expect(mapCenterNow({ center: DEFAULT_CENTER, bounds: null }, DEFAULT_CENTER)).toEqual(DEFAULT_CENTER); // nothing saved yet
  expect(mapCenterNow({ center: DEFAULT_CENTER, bounds: null }, undefined)).toEqual(DEFAULT_CENTER); // missing setting
});
