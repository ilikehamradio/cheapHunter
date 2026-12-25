// The forecast in plain words: word for word the CheapHunter Forecast web app's (webapp/plain.js), so both say the same.
import { cap, hourSpan, oddsLead, oddsWords, perDay, qOfRatio, sitLink, sitLinkAt, weatherWords } from '../../src/lib/plainWords';
import { sitWords, weatherByHour } from '../../src/lib/forecastServer';

test('oddsWords: a whole number of times from 1.75 up, plain words below, never "×"', () => {
  expect(oddsWords(3.1)).toBe('3 times better than usual');
  expect(oddsWords(1.75)).toBe('2 times better than usual');
  expect(oddsWords(1.74)).toBe('better than usual');
  expect(oddsWords(1.15)).toBe('better than usual');
  expect(oddsWords(1.14)).toBe('about usual');
  expect(oddsWords(0.88)).toBe('about usual');
  expect(oddsWords(0.87)).toBe('a bit worse than usual');
  expect(oddsWords(0.6)).toBe('a bit worse than usual');
  expect(oddsWords(0.59)).toBe('about half as good as usual');
  expect(oddsWords(0.35)).toBe('about half as good as usual');
  expect(oddsWords(0.34)).toBe('much worse than usual');
  expect(oddsWords(0)).toBe('much worse than usual');
  expect(oddsWords(NaN)).toBe('much worse than usual');
  expect(oddsWords(-1)).toBe('much worse than usual');
});

test('oddsLead: the color band as a lead-in', () => {
  expect(oddsLead(5, 3)).toBe('Best time: 3 times better than usual');
  expect(oddsLead(4, 1.5)).toBe('Good time: better than usual');
  expect(oddsLead(3, 1)).toBe('About usual');
  expect(oddsLead(2, 0.7)).toBe('Slow: a bit worse than usual');
  expect(oddsLead(1, 0.2)).toBe('Slow: much worse than usual');
  expect([0.5, 0.7, 1, 1.5, 2].map(qOfRatio)).toEqual([1, 2, 3, 4, 5]);
  expect(cap('about usual')).toBe('About usual');
});

test('weatherWords: temperature, sky or rain/snow, wind; no air pressure', () => {
  expect(weatherWords({ temp_f: 27.4, cloud_pct: 80, wind_mph: 3 })).toEqual(['27°F', 'cloudy', 'calm']);
  expect(weatherWords({ temp_f: 45, cloud_pct: 30, wind_mph: 12 })).toEqual(['45°F', 'partly cloudy', 'breezy']);
  expect(weatherWords({ temp_f: 45, cloud_pct: 29, wind_mph: 20 })).toEqual(['45°F', 'clear', 'windy']);
  expect(weatherWords({ temp_f: 40, precip_in: 0.02, cloud_pct: 100, wind_mph: 5 })).toEqual(['40°F', 'rain', 'light wind']);
  expect(weatherWords({ temp_f: 30, precip_in: 0.01 })).toEqual(['30°F', 'snow']);
  expect(weatherWords({ temp_f: null })).toEqual([]);
  expect(weatherWords(undefined)).toEqual([]);
  expect(weatherWords({ temp_f: 50, pressure_inhg: 29.8 } as any).join(' ')).not.toMatch(/inHg|29/);
});

test('hourSpan: the hour to the next one, AM/PM once when they match', () => {
  expect(hourSpan(7)).toBe('7–8 AM');
  expect(hourSpan(11)).toBe('11 AM–12 PM');
  expect(hourSpan(12)).toBe('12–1 PM');
  expect(hourSpan(23)).toBe('11 PM–12 AM');
  expect(hourSpan(0)).toBe('12–1 AM');
});

test('sitWords: a 2-hour window against the usual 2 hours, and its weather', () => {
  // usual 5% an hour: 9.75% in 2 hours; 42% is 4.3 times that
  expect(sitWords(0.42, 0.05, { ts: 'x', temp_f: 61, cloud_pct: 50, wind_mph: 2 })).toEqual({ odds: '4 times better than usual', weather: '61°F · partly cloudy · calm' });
  expect(sitWords(0.1, 0.05)).toEqual({ odds: 'About usual', weather: null });
  expect(sitWords(0.42, undefined)).toEqual({ odds: null, weather: null });
  expect(sitWords(0.42, 0)).toEqual({ odds: null, weather: null });
});

test('weatherByHour: a property’s own hours when it has them, else the forecast’s', () => {
  const fc = {
    animals: {},
    hours: [{ ts: '2026-12-25T07:00:00', temp_f: 20 }],
    properties: [{ property_id: 2, name: 'B', hours: [{ ts: '2026-12-25T07:00', temp_f: 30 }] }],
  };
  expect(weatherByHour(fc).get('2026-12-25T07')?.temp_f).toBe(20);
  expect(weatherByHour(fc, 2).get('2026-12-25T07')?.temp_f).toBe(30);
  expect(weatherByHour(fc, 9).get('2026-12-25T07')?.temp_f).toBe(20);
  expect(weatherByHour(null).size).toBe(0);
});

test('sitLink: the best-sit card link by the hour the sit starts, the same rule as the web app', () => {
  expect(sitLink(4)).toBe('See this morning \u203a');
  expect(sitLink(7)).toBe('See this morning \u203a');
  expect(sitLink(10)).toBe('See this morning \u203a');
  expect(sitLink(11)).toBe('See this afternoon \u203a');
  expect(sitLink(14)).toBe('See this afternoon \u203a');
  expect(sitLink(15)).toBe('See this evening \u203a');
  expect(sitLink(19)).toBe('See this evening \u203a');
  expect(sitLink(20)).toBe('See these hours \u203a');
  expect(sitLink(0)).toBe('See these hours \u203a');
  expect(sitLink(3)).toBe('See these hours \u203a');
});

test('sitLink names the day for sits after today (U1): tomorrow, then the weekday, the same as the web app', () => {
  expect(sitLink(7, 1)).toBe('See tomorrow morning \u203a');
  expect(sitLink(12, 1)).toBe('See tomorrow afternoon \u203a');
  expect(sitLink(16, 1)).toBe('See tomorrow evening \u203a');
  expect(sitLink(21, 1)).toBe('See tomorrow \u203a');
  expect(sitLink(7, 3, 'Saturday')).toBe('See Saturday morning \u203a');
  expect(sitLink(16, 6, 'Thursday')).toBe('See Thursday evening \u203a');
  expect(sitLink(21, 2, 'Sunday')).toBe('See Sunday \u203a');
  // from a sit's start time and today's date
  expect(sitLinkAt('2026-12-25T07:00:00', '2026-12-25')).toBe('See this morning \u203a');
  expect(sitLinkAt('2026-12-26T16:00:00', '2026-12-25')).toBe('See tomorrow evening \u203a');
  expect(sitLinkAt('2026-12-26T07:00:00', '2026-12-24')).toBe('See Saturday morning \u203a');
  expect(sitLinkAt('2027-01-01T07:00:00', '2026-12-31')).toBe('See tomorrow morning \u203a');
});

test('perDay (U2): how often animals come, visits a day in plain words, the same as the web app', () => {
  expect(perDay(3, 'deer visit')).toBe('3 deer visits a day');
  expect(perDay(2.6)).toBe('about 3 visits a day');
  expect(perDay(1)).toBe('1 visit a day');
  expect(perDay(1.3)).toBe('about 1 visit a day');
  expect(perDay(0.7)).toBe('about 1 visit a day');
  expect(perDay(0.5)).toBe('about 1 visit every 2 days');
  expect(perDay(0.25)).toBe('about 1 visit every 4 days');
  expect(perDay(0.01)).toBe('less than 1 visit a month');
  expect(perDay(0)).toBe('no visits yet');
});
