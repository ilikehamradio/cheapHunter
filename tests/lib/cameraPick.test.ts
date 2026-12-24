import { expect, test } from 'vitest';
import { allLabel, cameraPickGroups, cameraPickValue, parseCameraPick } from '../../src/lib/cameraPick';

const props = [
  { property_id: 1, name: 'West Fork' },
  { property_id: 2, name: 'Clear Creek' },
  { property_id: 3, name: 'Empty lot' },
];
const cams = [
  { camera: 'cam-a', name: 'North ridge', property_id: 1 },
  { camera: 'cam-b', name: 'Feeder', property_id: 1 },
  { camera: 'cam-c', name: 'Feeder', property_id: 2 },
  { camera: 'cam-d', name: 'Loose', property_id: undefined },
];

test('several properties: a group each (properties without cameras left out), "All cameras at" first, then loose cameras', () => {
  const g = cameraPickGroups(props, cams);
  expect(g.map((x) => x.label)).toEqual(['West Fork', 'Clear Creek', 'Other cameras']);
  expect(g[0].opts.map((o) => o.label)).toEqual(['All cameras at West Fork', 'North ridge', 'Feeder (cam-b)']);
  expect(g[1].opts.map((o) => o.value)).toEqual(['p:2', 'c:cam-c']);
  expect(g[2].opts.map((o) => o.value)).toEqual(['c:cam-d']);
  expect(allLabel(g)).toBe('All properties');
});

test('one property: a plain list of its cameras; "All cameras at" only when that property is the one picked', () => {
  const one = cams.slice(0, 2);
  expect(cameraPickGroups(props, one)).toEqual([{ label: null, opts: [
    { value: 'c:cam-a', label: 'North ridge', title: 'North ridge' },
    { value: 'c:cam-b', label: 'Feeder', title: 'Feeder' },
  ] }]);
  expect(cameraPickGroups(props, one, 1)[0].opts[0]).toEqual({ value: 'p:1', label: 'All cameras at West Fork', title: 'West Fork' });
  expect(allLabel(cameraPickGroups(props, one))).toBe('All cameras');
});

test('values both ways; a camera brings its property', () => {
  expect(cameraPickValue()).toBe('all');
  expect(cameraPickValue(2)).toBe('p:2');
  expect(cameraPickValue(2, 'cam-c')).toBe('c:cam-c');
  const of = (c: string) => cams.find((x) => x.camera === c)?.property_id;
  expect(parseCameraPick('all', of)).toEqual({ propertyId: undefined, cameraId: undefined });
  expect(parseCameraPick('p:2', of)).toEqual({ propertyId: 2, cameraId: undefined });
  expect(parseCameraPick('c:cam-c', of)).toEqual({ propertyId: 2, cameraId: 'cam-c' });
});
