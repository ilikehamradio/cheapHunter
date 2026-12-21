import {
  cleanGame, fromLocalInput, GAME, gameSummary, harvestSummary, hasGame, hasHarvestDetails, isAntlered, NO_GAME, OTHER_GAME, takenDate, takenDateTime, toLocalInput,
  WEAPONS, withDefaultTakenAt,
} from '../../src/lib/game';
import { WAYPOINT_ICONS } from '../../src/lib/markups';

describe('the game table', () => {
  test('ids are unique, and so are subtype ids within a game', () => {
    const ids = GAME.map((g) => g.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const g of GAME) expect(new Set(g.subtypes.map((s) => s.id)).size).toBe(g.subtypes.length);
    expect(new Set(WEAPONS.map((w) => w.id)).size).toBe(WEAPONS.length);
  });

  test('has the common North American game, with Other last', () => {
    expect(ids()).toEqual(expect.arrayContaining(['deer', 'turkey', 'hog', 'elk', 'bear', 'coyote', 'waterfowl', 'small', OTHER_GAME]));
    expect(GAME.at(-1)!.id).toBe(OTHER_GAME);
    const subs = (id: string) => GAME.find((g) => g.id === id)!.subtypes.map((s) => s.label);
    expect(subs('deer')).toEqual(['Buck', 'Doe', 'Fawn', 'Unknown']);
    expect(subs('turkey')).toEqual(['Gobbler (tom)', 'Jake', 'Hen']);
    expect(subs('hog')).toEqual(['Boar', 'Sow', 'Shoat']);
    expect(subs('elk')).toEqual(['Bull', 'Cow', 'Calf']);
    expect(subs('waterfowl')).toEqual(['Duck', 'Goose']);
    expect(subs('small')).toEqual(['Squirrel', 'Rabbit']);
    expect(WEAPONS.map((w) => w.label)).toEqual(['Rifle', 'Bow', 'Crossbow', 'Muzzleloader', 'Shotgun', 'Handgun', 'Other']);
  });
  const ids = () => GAME.map((g) => g.id);

  test('only antlered males (bucks and bulls) get antler points', () => {
    const antlered = GAME.flatMap((g) => g.subtypes.filter((s) => s.antlered).map((s) => `${g.id}/${s.id}`));
    expect(antlered).toEqual(['deer/buck', 'elk/bull', 'moose/bull']);
    expect(isAntlered('deer', 'buck')).toBe(true);
    expect(isAntlered('deer', 'doe')).toBe(false);
    expect(isAntlered('hog', 'boar')).toBe(false);
    expect(isAntlered('deer', null)).toBe(false);
    expect(isAntlered(null, 'buck')).toBe(false);
  });

  test('only Harvest and Sighting spots have a game; only Harvest has details', () => {
    expect(WAYPOINT_ICONS.filter((i) => hasGame(i.id)).map((i) => i.id).sort()).toEqual(['harvest', 'sighting']);
    expect(WAYPOINT_ICONS.filter((i) => hasHarvestDetails(i.id)).map((i) => i.id)).toEqual(['harvest']);
  });
});

describe('cleanGame', () => {
  const taken = new Date(2026, 10, 14, 6, 42).getTime();
  const full = { game: 'deer', gameSubtype: 'buck', gameOther: 'x', weapon: 'bow', weaponOther: 'y', antlerPoints: 8, weight: 182.44, weightUnit: 'lb' as const, takenAt: taken };

  test('a harvest keeps everything that applies', () => {
    expect(cleanGame('harvest', full)).toEqual({ ...full, gameOther: null, weaponOther: null, weight: 182.4 });
  });

  test('a sighting keeps game and subtype only', () => {
    expect(cleanGame('sighting', full)).toEqual({ ...NO_GAME, game: 'deer', gameSubtype: 'buck' });
  });

  test('other spot types keep nothing', () => {
    expect(cleanGame('stand', full)).toEqual(NO_GAME);
    expect(cleanGame('pin', full)).toEqual(NO_GAME);
  });

  test('points only on an antlered subtype', () => {
    expect(cleanGame('harvest', { ...full, gameSubtype: 'doe' })).toMatchObject({ gameSubtype: 'doe', antlerPoints: null, weapon: 'bow' });
    expect(cleanGame('harvest', { ...full, game: 'elk', gameSubtype: 'bull' }).antlerPoints).toBe(8);
    expect(cleanGame('harvest', { ...full, gameSubtype: null }).antlerPoints).toBeNull();
  });

  test('unknown ids, a subtype of another game and bad numbers are dropped', () => {
    expect(cleanGame('harvest', { ...full, game: 'dragon' })).toEqual({ ...NO_GAME, takenAt: taken }); // the time taken doesn't need a game
    expect(cleanGame('harvest', { ...full, gameSubtype: 'gobbler' })).toMatchObject({ game: 'deer', gameSubtype: null });
    expect(cleanGame('harvest', { ...full, weapon: 'laser' }).weapon).toBeNull();
    expect(cleanGame('harvest', { ...full, antlerPoints: -1 }).antlerPoints).toBeNull();
    expect(cleanGame('harvest', { ...full, antlerPoints: 2.5 }).antlerPoints).toBeNull();
    expect(cleanGame('harvest', { ...full, weight: 0 })).toMatchObject({ weight: null, weightUnit: null });
    expect(cleanGame('harvest', { ...full, weight: NaN })).toMatchObject({ weight: null, weightUnit: null });
    expect(cleanGame('harvest', { ...full, weight: 1e9 })).toMatchObject({ weight: null, weightUnit: null });
  });

  test('a weight without a unit is in pounds; kg is kept', () => {
    expect(cleanGame('harvest', { ...full, weightUnit: null })).toMatchObject({ weight: 182.4, weightUnit: 'lb' });
    expect(cleanGame('harvest', { ...full, weight: 80, weightUnit: 'kg' })).toMatchObject({ weight: 80, weightUnit: 'kg' });
  });

  test('an "Other" weapon keeps its typed name on a harvest only', () => {
    const o = { ...full, weapon: 'other', weaponOther: '  Atlatl ' };
    expect(cleanGame('harvest', o)).toMatchObject({ weapon: 'other', weaponOther: 'Atlatl' });
    expect(cleanGame('harvest', { ...o, weaponOther: 'x'.repeat(200) }).weaponOther).toHaveLength(60);
    expect(cleanGame('harvest', { ...o, weaponOther: '  ' }).weaponOther).toBeNull();
    expect(cleanGame('harvest', { ...o, weapon: 'bow' }).weaponOther).toBeNull(); // not Other
    expect(cleanGame('sighting', o)).toMatchObject({ weapon: null, weaponOther: null });
    expect(cleanGame('stand', o).weaponOther).toBeNull();
    expect(cleanGame('harvest', { ...o, game: null }).weaponOther).toBeNull(); // no game: nothing kept
  });

  test('"Other" keeps its typed name, trimmed and capped', () => {
    expect(cleanGame('sighting', { game: OTHER_GAME, gameOther: '  Bobcat ' })).toMatchObject({ game: OTHER_GAME, gameOther: 'Bobcat' });
    expect(cleanGame('sighting', { game: OTHER_GAME, gameOther: '   ' }).gameOther).toBeNull();
    expect(cleanGame('sighting', { game: OTHER_GAME, gameOther: 'x'.repeat(200) }).gameOther).toHaveLength(60);
  });
});

test('summaries', () => {
  expect(gameSummary({ game: 'deer', gameSubtype: 'buck' })).toBe('Deer · Buck');
  expect(gameSummary({ game: 'turkey' })).toBe('Turkey');
  expect(gameSummary({ game: OTHER_GAME, gameOther: 'Bobcat' })).toBe('Other: Bobcat');
  expect(gameSummary({ game: OTHER_GAME })).toBe('Other');
  expect(gameSummary(NO_GAME)).toBe('');
  expect(harvestSummary({ weapon: 'rifle', antlerPoints: 8, weight: 180, weightUnit: 'lb' })).toBe('Rifle · 8 points · 180 lb');
  expect(harvestSummary({ antlerPoints: 1, weight: 80, weightUnit: 'kg' })).toBe('1 point · 80 kg');
  expect(harvestSummary({ weapon: 'other', weaponOther: 'Atlatl', weight: 90 })).toBe('Other: Atlatl · 90 lb');
  expect(harvestSummary({ weapon: 'other' })).toBe('Other');
  expect(harvestSummary(NO_GAME)).toBe('');
});

describe('date and time taken (harvest only)', () => {
  const taken = new Date(2026, 10, 14, 6, 42).getTime(); // local time

  test('kept on a harvest, with or without a game', () => {
    expect(cleanGame('harvest', { game: 'deer', takenAt: taken }).takenAt).toBe(taken);
    expect(cleanGame('harvest', { takenAt: taken })).toEqual({ ...NO_GAME, takenAt: taken });
    expect(cleanGame('harvest', { takenAt: taken + 0.4 }).takenAt).toBe(taken); // whole ms
  });

  test('cleared on a sighting or any other type, like the other harvest details', () => {
    expect(cleanGame('sighting', { game: 'deer', takenAt: taken }).takenAt).toBeNull();
    expect(cleanGame('sighting', { takenAt: taken }).takenAt).toBeNull();
    for (const icon of ['stand', 'pin', 'camera']) expect(cleanGame(icon, { game: 'deer', takenAt: taken })).toEqual(NO_GAME);
  });

  test('empty or damaged values are dropped', () => {
    expect(cleanGame('harvest', { takenAt: null }).takenAt).toBeNull();
    expect(cleanGame('harvest', {}).takenAt).toBeNull();
    for (const bad of [NaN, Infinity, -1e13, Date.UTC(1899, 0, 1), Date.UTC(2300, 0, 1), '2026-11-14' as unknown as number]) {
      expect(cleanGame('harvest', { takenAt: bad }).takenAt).toBeNull();
    }
  });

  test('a new harvest defaults to now; an existing value is never replaced', () => {
    const now = new Date(2026, 11, 20, 9, 5).getTime();
    expect(withDefaultTakenAt('harvest', { ...NO_GAME }, now).takenAt).toBe(now);
    expect(withDefaultTakenAt('harvest', { ...NO_GAME, takenAt: taken }, now).takenAt).toBe(taken);
    // other types get no default
    for (const icon of ['sighting', 'stand', 'pin']) expect(withDefaultTakenAt(icon, { ...NO_GAME }, now).takenAt).toBeNull();
    // the same object back when nothing changes
    const f = { ...NO_GAME, takenAt: taken };
    expect(withDefaultTakenAt('harvest', f, now)).toBe(f);
  });

  test('datetime-local values round trip in local time', () => {
    expect(toLocalInput(taken)).toBe('2026-11-14T06:42');
    expect(fromLocalInput('2026-11-14T06:42')).toBe(taken);
    expect(fromLocalInput('2026-11-14T06:42:30')).toBe(taken + 30e3);
    expect(fromLocalInput(toLocalInput(taken))).toBe(taken);
    expect(toLocalInput(null)).toBe('');
    expect(toLocalInput(undefined)).toBe('');
    expect(toLocalInput(NaN)).toBe('');
    for (const bad of ['', '  ', 'tomorrow', '2026-11-14']) expect(fromLocalInput(bad)).toBeNull();
  });

  test('summary: the time taken leads the harvest details', () => {
    expect(takenDate(taken)).toBe(new Date(taken).toLocaleDateString([], { dateStyle: 'medium' }));
    expect(takenDateTime(taken)).toBe(new Date(taken).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }));
    expect(harvestSummary({ takenAt: taken, weapon: 'rifle' })).toBe(`Taken ${takenDateTime(taken)} · Rifle`);
    expect(harvestSummary({ takenAt: taken })).toBe(`Taken ${takenDateTime(taken)}`);
    expect(harvestSummary({ takenAt: null, weapon: 'bow' })).toBe('Bow');
  });
});
