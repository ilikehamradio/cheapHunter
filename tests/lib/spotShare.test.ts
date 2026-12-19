import { draftWaypoint } from '../../src/lib/markups';
import { shareChoices, shareText, shareWarning } from '../../src/lib/spotShare';

const spot = () => ({ ...draftWaypoint(-85.4, 35.9, 'camera', 'Creek cam'), notes: 'Card swapped 12/1', photos: ['photos/a.jpg', 'photos/b.jpg'], created: Date.UTC(2026, 11, 1, 12) });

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
  expect(all).toContain('35.900000');
  expect(all).toContain('https://maps.google.com/?q=35.900000,-85.400000');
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
