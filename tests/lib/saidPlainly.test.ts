// What newer servers say in plain words: whose location a property uses, which cameras are behind, photos dated in the
// future, photos without a date. Older servers don't send any of it, and junk is never shown. All values are made up.
import { normalizePatterns } from '../../src/lib/chf/client';
import { normalizeForecast } from '../../src/lib/forecastServer';
import { retryList, runUpload, summaryText, type PickedPhoto } from '../../src/lib/serverUpload';
import { normalizeProperty, propertyPatch, propertyValue, usedBy, type Property } from '../../src/server/places';

const JUNK = [undefined, 7, {}, [], true, '', '   '];

describe('whose location a property uses (location_from)', () => {
  const prop = (o: object) => normalizeProperty({ property_id: 2, name: 'Back forty', lat: null, lon: null, cameras: [], rut: {}, ...o }) as Property;
  test.each([
    ['default', '', 'Uses the server’s location'],
    ['cameras', '', 'Uses its cameras’ location'],
    // the server's own answer for this property wins over the one for the whole server
    ['cameras', 'server', 'Uses its cameras’ location'],
    [null, 'server', 'Needs a location'],
  ] as const)('%j with the server-wide answer %j: %s', (from, used, said) => {
    const p = prop({ location_from: from });
    expect(propertyValue(p, used)).toEqual({ text: said, warn: said.startsWith('Needs') });
    expect('problem' in propertyPatch(p, { name: p.name, note: 'x', spot: '', rut: '' }, used)).toBe(said.startsWith('Needs'));
  });
  test.each([...JUNK, 'own', 'moon'])('an older server or junk (%j): as before', (from) => {
    const p = prop({ location_from: from });
    expect(p.from).toBeUndefined();
    expect(propertyValue(p, 'server').text).toBe('Uses the server’s location');
    expect(propertyValue(p, 'cameras').text).toBe('Uses your cameras’ spots');
    expect(propertyValue(p).text).toBe('Needs a location');
  });
  test('one with its own location says nothing', () => {
    const p = prop({ lat: 33.3, lon: -108.45, location_from: 'own' });
    expect(usedBy(p, 'server')).toBe('');
    expect(propertyValue(p, 'server').text).toBe('No rut date');
  });
});

describe('sentences shown as sent', () => {
  const NOTE = 'Creek’s newest photo is from Nov 9. Any photos it took since aren’t in yet, so these counts leave them out.';
  test('the camera that is behind, and photos dated in the future', () => {
    expect(normalizeForecast({ animals: {}, hours: [], behind_note: `  ${NOTE}\n` } as any).behind_note).toBe(NOTE);
    expect(normalizePatterns({ future_note: ` ${NOTE} ` }).futureNote).toBe(NOTE);
  });
  test.each([...JUNK, null])('%j: nothing', (v) => {
    expect('behind_note' in normalizeForecast({ animals: {}, hours: [], behind_note: v } as any)).toBe(false);
    expect(normalizePatterns({ future_note: v }).futureNote).toBeNull();
  });
  test('never a screen of text', () => {
    expect(normalizeForecast({ animals: {}, hours: [], behind_note: 'a '.repeat(5000) } as any).behind_note!.length).toBeLessThanOrEqual(600);
    expect(normalizePatterns({ future_note: 'a '.repeat(5000) }).futureNote!.length).toBeLessThanOrEqual(600);
  });
});

describe('photos without a date (reason no_date)', () => {
  const photo = (name: string): PickedPhoto => ({ name, size: 10 });
  const run = (answers: Record<string, any>, files: PickedPhoto[]) =>
    runUpload('upl_1', 'creek', files, { deps: { begin: async () => 'x', finish: async () => {}, wait: async () => {}, have: async () => null, send: async (_id, f) => answers[f.name] } });
  test('counted apart, named, sent once and never on the try-again list', async () => {
    const s = await run(
      { 'A.JPG': { result: 'added' }, 'B.JPG': { result: 'failed', reason: 'no_date', message: 'The photo has no date in it.' }, 'C.JPG': { result: 'failed', message: 'The photo is cut short.' } },
      ['A.JPG', 'B.JPG', 'C.JPG'].map(photo),
    );
    expect(s.undated).toEqual(['B.JPG']);
    expect(s.counts).toEqual({ added: 1, already: 0, not_photo: 0, too_big: 0, failed: 1, no_date: 1 });
    expect(s.done).toBe(3);
    expect(summaryText(s.counts)).toBe("1 added, 1 without a date, 1 didn't upload");
    expect(retryList(s).map((f) => f.name)).toEqual(['C.JPG']);
  });
  test.each([...JUNK, null, 'NO_DATE', 'later'])('another reason (%j) is a photo that failed, as before', async (reason) => {
    const s = await run({ 'B.JPG': { result: 'failed', reason } }, [photo('B.JPG')]);
    expect(s.undated).toEqual([]);
    expect(s.counts).toEqual({ added: 0, already: 0, not_photo: 0, too_big: 0, failed: 1 });
    expect(retryList(s)).toHaveLength(1);
  });
  test('the reason beside another result changes nothing, and "no_date" is no result of its own', async () => {
    const s = await run({ 'A.JPG': { result: 'failed', reason: 'no_date' }, 'B.JPG': { result: 'added', reason: 'no_date' }, 'C.JPG': { result: 'no_date' }, 'D.JPG': null }, ['A.JPG', 'B.JPG', 'C.JPG', 'D.JPG'].map(photo));
    expect(s.counts).toEqual({ added: 1, already: 0, not_photo: 0, too_big: 0, failed: 2, no_date: 1 });
    expect(s.undated).toEqual(['A.JPG']);
  });
});
