import { draftWaypoint } from '../../src/lib/markups';
import { shareChoices, shareText, shareWarning } from '../../src/lib/spotShare';
import { takenDateTime } from '../../src/lib/game';

const spot = () => ({ ...draftWaypoint(-89.8, 39.9, 'camera', 'Creek cam'), notes: 'Card swapped 12/1', photos: ['photos/a.jpg', 'photos/b.jpg'], created: Date.UTC(2026, 11, 1, 12) });

test('the checklist only offers what the spot has', () => {
  expect(shareChoices(spot()).map((c) => c.value)).toEqual(['name', 'type', 'coords', 'notes', 'date', 'photos']);
  expect(shareChoices(spot()).at(-1)!.label).toBe('2 photos');
  const bare = { ...spot(), notes: '  ', photos: [] };
  expect(shareChoices(bare).map((c) => c.value)).toEqual(['name', 'type', 'coords', 'date']);
});

test('the text holds only what was checked', () => {
  const all = shareText(spot(), ['name', 'type', 'coords', 'notes', 'date'], 'dd');
  expect(all).toContain('Creek cam');
  expect(all).toContain('Trail Camera');
  expect(all).toContain('39.900000');
  expect(all).toContain('https://maps.google.com/?q=39.900000,-89.800000');
  expect(all).toContain('Card swapped 12/1');
  const some = shareText(spot(), ['coords'], 'dd');
  expect(some).not.toContain('Creek cam');
  expect(some).not.toContain('Card swapped');
  expect(some).not.toContain('Trail Camera');
});

test('the warning mentions hidden photo data and state rules', () => {
  expect(shareWarning(spot())).toMatch(/without their hidden location/);
  expect(shareWarning(spot())).toMatch(/trail-camera images/);
  expect(shareWarning({ ...spot(), icon: 'stand', photos: [] })).not.toMatch(/photo|trail-camera/i);
  expect(shareWarning(spot())).toMatch(/Check your state's regulations/);
});

describe('game and harvest details', () => {
  const buck = () => ({
    ...draftWaypoint(-89.8, 39.9, 'harvest', 'Ridge buck'),
    game: 'deer', gameSubtype: 'buck', weapon: 'rifle', antlerPoints: 8, weight: 180, weightUnit: 'lb' as const,
    takenAt: null, // the time taken has its own tests below
  });

  test('game and subtype are offered (checked); harvest details are offered unchecked', () => {
    const c = shareChoices(buck());
    expect(c.map((x) => x.value)).toEqual(['name', 'type', 'game', 'harvest', 'coords', 'date']);
    expect(c.find((x) => x.value === 'game')).toMatchObject({ label: 'Game: Deer · Buck' });
    expect(c.find((x) => x.value === 'game')!.checked ?? true).toBe(true);
    expect(c.find((x) => x.value === 'harvest')).toMatchObject({ label: 'Harvest details: Rifle · 8 points · 180 lb', checked: false });
  });

  test('a spot without them offers neither', () => {
    expect(shareChoices({ ...buck(), game: null, gameSubtype: null, weapon: null, antlerPoints: null, weight: null, weightUnit: null }).map((x) => x.value)).toEqual(['name', 'type', 'coords', 'date']);
    expect(shareChoices({ ...buck(), weapon: null, antlerPoints: null, weight: null, weightUnit: null }).map((x) => x.value)).not.toContain('harvest');
  });

  test('the text has the game, and the harvest details only when checked', () => {
    const def = shareText(buck(), ['name', 'type', 'game', 'coords'], 'dd');
    expect(def).toContain('Harvest\nDeer · Buck');
    expect(def).not.toMatch(/Rifle|points|lb/);
    expect(shareText(buck(), ['type', 'game', 'harvest'], 'dd')).toBe('Harvest\nDeer · Buck\nRifle · 8 points · 180 lb');
    expect(shareText(buck(), ['coords'], 'dd')).not.toMatch(/Deer|Rifle/);
  });

  test('what the default checklist sends never holds the harvest details', () => {
    const checked = shareChoices(buck()).filter((c) => c.checked !== false).map((c) => c.value);
    expect(shareText(buck(), checked, 'dd')).not.toMatch(/Rifle|8 points|180/);
  });
});

test('sharing from the editor after a type change leaves out what the new type does not use', () => {
  const w = { ...draftWaypoint(0, 0, 'harvest', 'X'), game: 'deer', gameSubtype: 'buck', weapon: 'rifle', antlerPoints: 8, weight: 180, weightUnit: 'lb' as const };
  expect(shareChoices({ ...w, icon: 'sighting' }).map((c) => c.value)).toEqual(['name', 'type', 'game', 'coords', 'date']);
  expect(shareChoices({ ...w, icon: 'stand' }).map((c) => c.value)).toEqual(['name', 'type', 'coords', 'date']);
  expect(shareText({ ...w, icon: 'stand' }, ['type', 'game', 'harvest'], 'dd')).toBe('Tree Stand');
  expect(shareText({ ...w, icon: 'sighting' }, ['game', 'harvest'], 'dd')).toBe('Deer · Buck');
});

test('an "Other" weapon name is a harvest detail: offered unchecked, sent only when checked', () => {
  const w = { ...draftWaypoint(0, 0, 'harvest', 'X'), game: 'hog', weapon: 'other', weaponOther: 'Spear', takenAt: null };
  const c = shareChoices(w);
  expect(c.find((x) => x.value === 'harvest')).toMatchObject({ label: 'Harvest details: Other: Spear', checked: false });
  const checked = c.filter((x) => x.checked !== false).map((x) => x.value);
  expect(shareText(w, checked, 'dd')).not.toContain('Spear');
  expect(shareText(w, ['game', 'harvest'], 'dd')).toBe('Hog\nOther: Spear');
});

describe('date and time taken', () => {
  const taken = new Date(2026, 10, 14, 6, 42).getTime();
  const w = () => ({ ...draftWaypoint(-89.8, 39.9, 'harvest', 'Ridge buck'), game: 'deer', gameSubtype: 'buck', weapon: 'bow', takenAt: taken });

  test('is a harvest detail: in the "Harvest details" line, unchecked', () => {
    const c = shareChoices(w());
    expect(c.find((x) => x.value === 'harvest')).toMatchObject({ label: `Harvest details: Taken ${takenDateTime(taken)} · Bow`, checked: false });
  });

  test('a new harvest (taken "now") offers it, unchecked, even with no other details', () => {
    const fresh = draftWaypoint(-89.8, 39.9, 'harvest', 'X');
    expect(fresh.takenAt).not.toBeNull();
    expect(shareChoices(fresh).find((x) => x.value === 'harvest')).toMatchObject({ label: `Harvest details: Taken ${takenDateTime(fresh.takenAt!)}`, checked: false });
  });

  test('the default checklist leaves it out; checking "Harvest details" sends it', () => {
    const checked = shareChoices(w()).filter((c) => c.checked !== false).map((c) => c.value);
    expect(shareText(w(), checked, 'dd')).not.toContain('Taken');
    expect(shareText(w(), ['type', 'game', 'harvest'], 'dd')).toBe(`Harvest\nDeer · Buck\nTaken ${takenDateTime(taken)} · Bow`);
  });

  test('a sighting or other type never sends it, even if the editor still holds one', () => {
    expect(shareText({ ...w(), icon: 'sighting' }, ['harvest'], 'dd')).toBe('');
    expect(shareChoices({ ...w(), icon: 'sighting' }).map((c) => c.value)).not.toContain('harvest');
  });
});
