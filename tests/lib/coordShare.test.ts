import { coordMenu, coordSource, SOURCE_CAPTION } from '../../src/lib/coordShare';

const base = { meText: '33.29650, -108.45350', centerText: '33.30000, -108.45000', nextFormat: 'degrees, minutes, seconds' };

test('the pill shows you only while following with a fix; otherwise the map center', () => {
  expect(coordSource(true, true)).toBe('me');
  expect(coordSource(false, true)).toBe('center');
  expect(coordSource(true, false)).toBe('center');
  expect(SOURCE_CAPTION).toEqual({ me: 'You', center: 'Map center (+)' });
});

test('with a fix, the photo and share options use YOUR position; the map center is offered separately and named', () => {
  const m = coordMenu({ ...base, source: 'center', haveFix: true });
  expect(m.options[0]).toEqual({ text: 'Take a photo with my position', value: 'photo-me' });
  expect(m.options.map((o) => o.value)).toEqual(['photo-me', 'gallery-me', 'share-me', 'copy-me', 'share-center', 'copy-center', 'format']);
  expect(m.header).toBe('You: 33.29650, -108.45350\nMap center (+): 33.30000, -108.45000');
});

test('following: only your position (the center is you)', () => {
  const m = coordMenu({ ...base, source: 'me', haveFix: true });
  expect(m.options.some((o) => o.value.endsWith('-center'))).toBe(false);
  expect(m.header).toBe('You: 33.29650, -108.45350');
});

test('no fix: every option says "map center" and the header says why', () => {
  const m = coordMenu({ ...base, meText: null, source: 'center', haveFix: false });
  expect(m.header).toMatch(/^No GPS fix yet\. Map center \(\+\)/);
  for (const o of m.options.filter((o) => o.value !== 'format')) expect(o.text).toMatch(/map center/);
});
