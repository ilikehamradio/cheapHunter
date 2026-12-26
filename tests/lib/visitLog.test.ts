// "I was at a camera" (A11): the visit form's choices.
import { boxValue, fromBox, startWhere, visitProblem, whenPicks, whereAsChips, whereGroups } from '../../src/lib/visitLog';

const P1 = { property_id: 1, name: 'North tract' };
const P2 = { property_id: 2, name: 'South tract' };

test('cameras by property, each property ending with Several cameras', () => {
  const g = whereGroups([P1, P2], [{ camera: 'a', name: 'Feeder', property_id: 1 }, { camera: 'c', name: 'Creek', property_id: 2 }, { camera: 'd', name: 'Ridge', property_id: 2 }]);
  expect(g.map((x) => x.label)).toEqual(['North tract', 'South tract']);
  expect(g[1].picks.map((x) => x.value)).toEqual(['c:c', 'c:d', 'p:2']);
  expect(g[1].picks[2]).toMatchObject({ label: 'Several cameras at South tract', propertyId: 2 });
  expect(g[0].picks[0]).toMatchObject({ camera: 'a', propertyId: 1 });
  expect(whereAsChips(g)).toBe(false);          // several properties: a drop-down
});

test('one property: chips while few, a drop-down for many cameras', () => {
  const few = whereGroups([P1], [{ camera: 'a', name: 'Feeder', property_id: 1 }, { camera: 'b', name: 'Ridge', property_id: 1 }]);
  expect(few).toEqual([{ label: null, picks: expect.any(Array) }]);
  expect(few[0].picks.map((x) => x.label)).toEqual(['Feeder', 'Ridge', 'Several cameras']);
  expect(whereAsChips(few)).toBe(true);
  const one = whereGroups([P1], [{ camera: 'a', name: 'Feeder', property_id: 1 }]);
  expect(one[0].picks.map((x) => x.value)).toEqual(['c:a']);       // one camera: no "Several cameras"
  const many = whereGroups([P1], Array.from({ length: 30 }, (_, i) => ({ camera: `c${i}`, name: `Camera by the old logging road ${i}`, property_id: 1 })));
  expect(whereAsChips(many)).toBe(false);
});

test('no cameras yet: somewhere at a property, or the server default with no properties known', () => {
  expect(whereGroups([P1, P2], [])[0].picks.map((x) => x.value)).toEqual(['p:1', 'p:2']);
  expect(whereGroups([], [])).toEqual([{ label: null, picks: [{ value: 'any', label: 'At my cameras' }] }]);
  expect(startWhere(whereGroups([], []), 'all')).toBe('any');
  expect(startWhere(whereGroups([P1], []), 'all')).toBe('p:1');
});

test('starts on the picked camera or property, the only camera, else nothing', () => {
  const g = whereGroups([P1, P2], [{ camera: 'a', name: 'Feeder', property_id: 1 }, { camera: 'c', name: 'Creek', property_id: 2 }]);
  expect(startWhere(g, 'c:c')).toBe('c:c');
  expect(startWhere(g, 'p:2')).toBe('p:2');
  expect(startWhere(g, 'all')).toBe('');
  expect(startWhere(g, 'c:gone')).toBe('');
  expect(startWhere(whereGroups([P1], [{ camera: 'a', name: 'Feeder', property_id: 1 }]), 'all')).toBe('c:a');
});

test('when: Just now, This morning (8 AM) only after 8:30, Yesterday at this time', () => {
  const early = whenPicks(new Date(2026, 11, 24, 7, 15));
  expect(early.map((x) => x.value)).toEqual(['now', 'yesterday']);
  const late = whenPicks(new Date(2026, 11, 24, 15, 40));
  expect(late.map((x) => x.label)).toEqual(['Just now', 'This morning', 'Yesterday']);
  expect(boxValue(late[1].at)).toBe('2026-12-24T08:00');
  expect(boxValue(late[2].at)).toBe('2026-12-23T15:40');
  expect(boxValue(whenPicks(new Date(2026, 0, 1, 9, 0))[2].at)).toBe('2025-12-31T09:00');
});

test('the time box and what stops a save', () => {
  expect(fromBox('2026-12-24T06:05')?.getHours()).toBe(6);
  expect(fromBox('')).toBeNull();
  expect(fromBox('2026-02-30T06:00')).toBeNull();
  const now = new Date(2026, 11, 24, 12, 0);
  expect(visitProblem('', now, now)).toBe('Pick the camera you were at.');
  expect(visitProblem('c:a', null, now)).toBe('Pick when you were there.');
  expect(visitProblem('c:a', new Date(2026, 11, 24, 14, 0), now)).toMatch(/future/);
  expect(visitProblem('c:a', new Date(2026, 11, 24, 12, 30), now)).toBeNull();
});

describe('Took the camera down (kind removed)', () => {
  const now = new Date(2026, 11, 24, 12, 0);
  test('offered only for a server that takes it, in the server\'s order', async () => {
    const { visitKinds } = await import('../../src/lib/visitLog');
    expect(visitKinds(true).map((k) => k.value)).toEqual(['card', 'refill', 'check', 'removed', 'other']);
    expect(visitKinds(true).find((k) => k.value === 'removed')!.label).toBe('Took the camera down');
    expect(visitKinds(false).map((k) => k.value)).toEqual(['card', 'refill', 'check', 'other']);
  });
  test('needs one camera: a property, "somewhere" or nothing picked says which camera, as the server does', () => {
    for (const where of ['', 'p:1', 'any', 'c', 'x:cam', ' c:cam']) expect(visitProblem(where, now, now, 'removed'), where).toBe('Pick the camera you took down.');
    expect(visitProblem('c:cam-a', now, now, 'removed')).toBeNull();
    // the other checks still come first where they apply, and other kinds are as before
    expect(visitProblem('c:cam-a', null, now, 'removed')).toBe('Pick when you were there.');
    expect(visitProblem('c:cam-a', new Date(2026, 11, 24, 14, 0), now, 'removed')).toMatch(/future/);
    for (const k of ['', 'card', 'refill', 'check', 'other'] as const) expect(visitProblem('p:1', now, now, k)).toBeNull();
    expect(visitProblem('', now, now, 'card')).toBe('Pick the camera you were at.');
  });
  test('takenDownSupported: the field being there at all, never junk', async () => {
    const { takenDownSupported, fitHint, normalizeForecast } = await import('../../src/lib/forecastServer');
    const fc = (over: Record<string, unknown>) => normalizeForecast({ status: 'ok', animals: {}, hours: [], ...over });
    expect(takenDownSupported(fc({}))).toBe(false);
    expect(takenDownSupported(fc({ fit_hint: null }))).toBe(true);
    expect(takenDownSupported(fc({ fit_hint: 'Log it.' }))).toBe(true);
    expect(takenDownSupported(fc({ fit_hint: 5 }))).toBe(true);
    for (const junk of [null, undefined, 5, 'x', [], true]) expect(takenDownSupported(junk)).toBe(false);
    // the hint: only for the owner, only under a note, only real words
    const note = 'Checked through Dec 12.';
    expect(fitHint(fc({ fit_note: note, fit_hint: '  Log   it. ' }), true)).toBe('Log it.');
    expect(fitHint(fc({ fit_note: note, fit_hint: 'Log it.' }), false)).toBeNull();
    expect(fitHint(fc({ fit_hint: 'Log it.' }), true)).toBeNull();
    for (const junk of [null, 5, '', ' ', '...', {}, [], true]) expect(fitHint(fc({ fit_note: note, fit_hint: junk }), true)).toBeNull();
    for (const junk of [null, undefined]) expect(fitHint(junk, true)).toBeNull();
  });
});
