import { readFileSync } from 'node:fs';
import { dayOutlook, lightTransition, shootingDay } from '../../src/lib/solunar';
import { spotPan } from '../../src/map/spotPan';

test.each([0, 15, 30, 45])('offline light matches Weather with %i minutes offset across DST dates', offset => {
  for (const month of [2, 10]) {
    const date = new Date(2026, month, month === 2 ? 8 : 1, 12);
    const tomorrow = new Date(date);
    tomorrow.setDate(date.getDate() + 1);
    const today = shootingDay(date, 36, -85, offset);
    const next = shootingDay(tomorrow, 36, -85, offset);
    const weather = dayOutlook(date, 36, -85, offset);
    expect(weather).toMatchObject({ legalStart: today.legalStart, legalEnd: today.legalEnd, sunrise: today.sunrise, sunset: today.sunset });
    expect(+today.sunrise - +today.legalStart).toBe(offset * 60000);
    expect(lightTransition(new Date(+today.legalStart - 1000), today, next)).toMatchObject({ label: 'Opens', remaining: '1m' });
    expect(lightTransition(today.legalStart, today, next)).toMatchObject({ label: 'Closes', time: today.legalEnd });
    expect(lightTransition(today.legalEnd, today, next)).toMatchObject({ nextDay: true, time: next.legalStart });
    expect(lightTransition(new Date(NaN), today, next)).toBeNull();
  }
});

test('no polar fallback time masquerades as legal light', () => {
  const day = shootingDay(new Date(2026, 5, 21), 89, 0, 30);
  expect(lightTransition(day.noon, day, day)).toBeNull();
});

test.each([8, 15, 19, 21])('spot selection and GPS moves preserve camera at zoom %i', zoom => {
  const box = { width: 320, height: 540 };
  const room = { left: 0, right: 270, top: 60, bottom: 320 };
  expect(spotPan([1, 2], { x: 140, y: 150 }, box, room)).toBeNull();
  const camera = { zoom, pitch: 20, bearing: 45 };
  const pan = spotPan([1, 2], { x: 160, y: 480 }, box, room);
  expect({ ...camera, ...pan }).toMatchObject({ ...camera, center: [1, 2], offset: [-25, -80] });
});

test('all styles and raised markers stay isolated below the gesture-transparent locator', () => {
  const page = readFileSync('src/views/MapPage.vue', 'utf8');
  expect(page).toMatch(/\.map \{[^}]*z-index: 0;[^}]*isolation: isolate;/);
  expect(page).toMatch(/\.center-mark \{[^}]*pointer-events: none;[^}]*z-index: 2;/);
  expect(page).toMatch(/\.bottom \{[^}]*z-index: 3;/);
});
