import { forward as toMgrs } from 'mgrs';
import { findSharedLocation } from '../../src/lib/sharedLocation';

const at = (input: string) => {
  const r = findSharedLocation(input);
  return r?.kind === 'coord' ? [+r.coord[1].toFixed(5), +r.coord[0].toFixed(5)] : r;
};

test.each([
  ['geo:40.07123,-89.26456', [40.07123, -89.26456]],
  ['geo:40.07123,-89.26456;u=12?z=17', [40.07123, -89.26456]],
  ['geo:0,0?q=40.07123,-89.26456(Deer%20stand)', [40.07123, -89.26456]],
  ['https://maps.google.com/?q=40.071230,-89.264560', [40.07123, -89.26456]],
  ['https://www.google.com/maps/search/?api=1&query=40.07123%2C-89.26456', [40.07123, -89.26456]],
  ['https://www.google.com/maps/@40.07123,-89.26456,17z', [40.07123, -89.26456]],
  ['https://www.google.com/maps/place/Example+Rd/@40.1,-89.3,15z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d40.07123!4d-89.26456', [40.07123, -89.26456]],
  ['https://www.google.com/maps/dir/?api=1&destination=40.07123,-89.26456', [40.07123, -89.26456]],
  ['https://maps.apple.com/?ll=40.07123,-89.26456&q=Camp', [40.07123, -89.26456]],
  ['https://maps.apple.com/?daddr=40.07123,-89.26456&dirflg=w', [40.07123, -89.26456]],
  ['https://www.openstreetmap.org/?mlat=40.07123&mlon=-89.26456#map=17/40.1/-89.3', [40.07123, -89.26456]],
  ['https://www.openstreetmap.org/#map=17/40.07123/-89.26456', [40.07123, -89.26456]],
  ['40.07123, -89.26456', [40.07123, -89.26456]],
  ['Meet me at 40.07123, -89.26456 by the gate', [40.07123, -89.26456]],
  ['meet at 40.07123,-89.26456 ok', [40.07123, -89.26456]],
  ['N 40.07123 W 89.26456', [40.07123, -89.26456]],
  ['40.07123° N, 89.26456° W', [40.07123, -89.26456]],
  [`40°4'16.4"N 89°15'52.4"W`, [40.07122, -89.26456]],
  ['stand is at 40°4′16.4″N 89°15′52.4″W', [40.07122, -89.26456]],
  // Cheap Hunter's own share text
  ['40.07123, -89.26456\nhttps://maps.google.com/?q=40.071230,-89.264560', [40.07123, -89.26456]],
  [`40°4'16.4"N 89°15'52.4"W (40.07123, -89.26456)\nhttps://maps.google.com/?q=40.071230,-89.264560`, [40.07123, -89.26456]],
])('%s', (input, expected) => {
  expect(at(input)).toEqual(expected);
});

test('MGRS, with and without spaces', () => {
  const ref = toMgrs([-89.26456, 40.07123], 5); // e.g. 16TCK...
  const spaced = ref.replace(/^(\d+[A-Z])([A-Z]{2})(\d{5})(\d{5})$/, '$1 $2 $3 $4');
  for (const s of [ref, spaced, `Grid ${spaced} at the creek`]) {
    const r = at(s) as number[];
    expect(r[0]).toBeCloseTo(40.07123, 4);
    expect(r[1]).toBeCloseTo(-89.26456, 4);
  }
});

test('the place name of a geo: link becomes the pin label', () => {
  expect(findSharedLocation('geo:0,0?q=40.07123,-89.26456(Deer%20stand)')).toMatchObject({ label: 'Deer stand' });
  expect(findSharedLocation('https://www.google.com/maps/place/Example+Rd/data=!3d40.07123!4d-89.26456')).toMatchObject({ label: 'Example Rd' });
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
