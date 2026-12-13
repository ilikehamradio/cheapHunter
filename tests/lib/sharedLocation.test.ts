import { forward as toMgrs } from 'mgrs';
import { findSharedLocation } from '../../src/lib/sharedLocation';

const at = (input: string) => {
  const r = findSharedLocation(input);
  return r?.kind === 'coord' ? [+r.coord[1].toFixed(5), +r.coord[0].toFixed(5)] : r;
};

test.each([
  ['geo:36.07123,-84.86456', [36.07123, -84.86456]],
  ['geo:36.07123,-84.86456;u=12?z=17', [36.07123, -84.86456]],
  ['geo:0,0?q=36.07123,-84.86456(Deer%20stand)', [36.07123, -84.86456]],
  ['https://maps.google.com/?q=36.071230,-84.864560', [36.07123, -84.86456]],
  ['https://www.google.com/maps/search/?api=1&query=36.07123%2C-84.86456', [36.07123, -84.86456]],
  ['https://www.google.com/maps/@36.07123,-84.86456,17z', [36.07123, -84.86456]],
  ['https://www.google.com/maps/place/Example+Rd/@36.1,-84.9,15z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d36.07123!4d-84.86456', [36.07123, -84.86456]],
  ['https://www.google.com/maps/dir/?api=1&destination=36.07123,-84.86456', [36.07123, -84.86456]],
  ['https://maps.apple.com/?ll=36.07123,-84.86456&q=Camp', [36.07123, -84.86456]],
  ['https://maps.apple.com/?daddr=36.07123,-84.86456&dirflg=w', [36.07123, -84.86456]],
  ['https://www.openstreetmap.org/?mlat=36.07123&mlon=-84.86456#map=17/36.1/-84.9', [36.07123, -84.86456]],
  ['https://www.openstreetmap.org/#map=17/36.07123/-84.86456', [36.07123, -84.86456]],
  ['36.07123, -84.86456', [36.07123, -84.86456]],
  ['Meet me at 36.07123, -84.86456 by the gate', [36.07123, -84.86456]],
  ['meet at 36.07123,-84.86456 ok', [36.07123, -84.86456]],
  ['N 36.07123 W 84.86456', [36.07123, -84.86456]],
  ['36.07123° N, 84.86456° W', [36.07123, -84.86456]],
  [`36°4'16.4"N 84°51'52.4"W`, [36.07122, -84.86456]],
  ['stand is at 36°4′16.4″N 84°51′52.4″W', [36.07122, -84.86456]],
  // Cheap Hunter's own share text
  ['36.07123, -84.86456\nhttps://maps.google.com/?q=36.071230,-84.864560', [36.07123, -84.86456]],
  [`36°4'16.4"N 84°51'52.4"W (36.07123, -84.86456)\nhttps://maps.google.com/?q=36.071230,-84.864560`, [36.07123, -84.86456]],
])('%s', (input, expected) => {
  expect(at(input)).toEqual(expected);
});

test('MGRS, with and without spaces', () => {
  const ref = toMgrs([-84.86456, 36.07123], 5); // e.g. 16SFE...
  const spaced = ref.replace(/^(\d+[A-Z])([A-Z]{2})(\d{5})(\d{5})$/, '$1 $2 $3 $4');
  for (const s of [ref, spaced, `Grid ${spaced} at the creek`]) {
    const r = at(s) as number[];
    expect(r[0]).toBeCloseTo(36.07123, 4);
    expect(r[1]).toBeCloseTo(-84.86456, 4);
  }
});

test('the place name of a geo: link becomes the pin label', () => {
  expect(findSharedLocation('geo:0,0?q=36.07123,-84.86456(Deer%20stand)')).toMatchObject({ label: 'Deer stand' });
  expect(findSharedLocation('https://www.google.com/maps/place/Example+Rd/data=!3d36.07123!4d-84.86456')).toMatchObject({ label: 'Example Rd' });
});

test('an address in a geo: link is searched for', () => {
  expect(findSharedLocation('geo:0,0?q=123+Example+Rd+Anytown+TN')).toEqual({ kind: 'query', query: '123 Example Rd Anytown TN' });
});

test('short links are followed online', () => {
  expect(findSharedLocation('Look https://maps.app.goo.gl/AbCdEf123')).toEqual({ kind: 'short', url: 'https://maps.app.goo.gl/AbCdEf123' });
});

test.each(['', 'see you at 5:30', 'it was $12.50, 14.99 with tax', 'geo:0,0', 'https://example.com/page', 'call 931-555-1234'])('nothing in %j', (s) => {
  expect(findSharedLocation(s)).toBeNull();
});
