import { ACCESS_LABELS, LAND_COLORS, LAND_LABELS, MANAGER_NAMES, publicLandClass } from '../../src/lib/publicLand';

describe('publicLandClass', () => {
  test.each([
    ['BLM', 'FED', 'blm'],
    ['USFS', 'FED', 'usfs'],
    ['NPS', 'FED', 'nps'],
    ['FWS', 'FED', 'fws'],
    ['DOD', 'FED', 'dod'],
    ['USACE', 'FED', 'fed'],
    ['TVA', 'FED', 'fed'],
    ['SLB', 'STAT', 'trust'],
    ['SDOL', 'STAT', 'trust'],
    ['SFW', 'STAT', 'state'],
    ['SDNR', 'STAT', 'state'],
    ['CITY', 'LOC', 'local'],
    ['RWD', 'DIST', 'local'],
    ['NGO', 'NGO', 'ngo'],
    ['TRIB', 'TRIB', 'tribal'],
    ['UNK', 'UNK', 'other'],
    ['', '', 'other'],
  ])('%s / %s → %s', (m, t, cls) => {
    expect(publicLandClass(m, t)).toBe(cls);
  });

  test('is case-insensitive and null-safe', () => {
    expect(publicLandClass('blm', 'fed')).toBe('blm');
    expect(publicLandClass(null, undefined)).toBe('other');
  });
});

describe('lookup tables', () => {
  test('every class has a color and a label, and colors are hex', () => {
    expect(Object.keys(LAND_COLORS).sort()).toEqual(Object.keys(LAND_LABELS).sort());
    Object.values(LAND_COLORS).forEach((c) => expect(c).toMatch(/^#[0-9A-F]{6}$/i));
  });

  test('PAD-US access codes and common agencies are named', () => {
    expect(Object.keys(ACCESS_LABELS).sort()).toEqual(['OA', 'RA', 'UK', 'XA']);
    for (const code of ['BLM', 'USFS', 'NPS', 'FWS', 'USACE', 'SFW', 'SDNR', 'TVA']) expect(MANAGER_NAMES[code]).toBeTruthy();
  });
});
