/**
 * A1: the My location button only centers and follows; the compass under the buttons switches "North up" / "Turns with
 * me" (remembered). A new install starts north up, and settings from before (heading up by default) are moved over.
 */
import { compassText, isTurned } from '../../src/map/mapTurn';
import { DEFAULT_SETTINGS, migrateSettings } from '../../src/lib/settings';

describe('new installs', () => {
  test('start following you north up, not turning', () => {
    expect(DEFAULT_SETTINGS.lastFollow).toBe('follow');
    expect(DEFAULT_SETTINGS.mapTurns).toBe(false);
  });
});

describe('migrateSettings', () => {
  test("an old install's heading up (the old default) becomes north-up following", () => {
    expect(migrateSettings({ lastFollow: 'headingUp', units: 'metric' })).toEqual({ lastFollow: 'follow', mapTurns: false, units: 'metric' });
  });
  test("an old install's north-up following or off is kept", () => {
    expect(migrateSettings({ lastFollow: 'follow' })).toEqual({ lastFollow: 'follow', mapTurns: false });
    expect(migrateSettings({ lastFollow: 'off' })).toEqual({ lastFollow: 'off', mapTurns: false });
  });
  test('settings that already have the compass choice are left alone', () => {
    expect(migrateSettings({ lastFollow: 'follow', mapTurns: true })).toEqual({ lastFollow: 'follow', mapTurns: true });
    expect(migrateSettings({ lastFollow: 'off', mapTurns: false })).toEqual({ lastFollow: 'off', mapTurns: false });
  });
  test("doesn't change what it's given", () => {
    const saved = { lastFollow: 'headingUp' };
    migrateSettings(saved);
    expect(saved).toEqual({ lastFollow: 'headingUp' });
  });
});

describe('isTurned', () => {
  test('north up, give or take half a degree, is not turned', () => {
    for (const b of [0, 0.4, -0.4, 359.6, 360, -360, 720.2]) expect(isTurned(b)).toBe(false);
  });
  test('anything else is', () => {
    for (const b of [1, -1, 90, 180, 359, -179]) expect(isTurned(b)).toBe(true);
  });
});

describe('compassText', () => {
  test('says how the map points, in plain words', () => {
    expect(compassText(false, false).label).toBe('North up');
    expect(compassText(true, false).label).toBe('Turns with me');
    expect(compassText(true, true).label).toBe('Turns with me');
    expect(compassText(false, true).label).toBe('Set north up');
  });
  test('screen readers hear the state and what a tap does', () => {
    expect(compassText(false, false).aria).toMatch(/north up.*turn with you/i);
    expect(compassText(true, false).aria).toMatch(/turns with you.*north up/i);
    expect(compassText(false, true).aria).toMatch(/turned.*north up/i);
  });
});
