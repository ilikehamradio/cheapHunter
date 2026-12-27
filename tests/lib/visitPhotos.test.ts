// A visit's photos and what a fix of one of them does to the season log at once. Made-up data.
import { dayUnits, normalizeSeason, spottedOn, type Season } from '../../src/lib/serverPhotos';
import { applyPhotoFix, cardPhoto, fixedLabels, hasAllDeer, inView, normalizeVisitPhotos, photoWords, type CardVisit, type PhotoLabel, type VisitPhoto } from '../../src/lib/visitPhotos';

const D = '2026-11-14';
const at = (t: string) => `${D}T${t}:00`;
const l = (label: string, count = 1, checked = false): PhotoLabel => ({ label, count, confidence: checked ? 1 : 0.7, checked });
const ph = (id: number, t: string, ...labels: PhotoLabel[]): VisitPhoto => ({ id, ts: at(t), camera: 'cam-a', labels });
/** The server's log for these photos (deer only), as it sends it. */
const season = (log: Record<string, any[]>): Season =>
  normalizeSeason({ groups: Object.keys(log), log, names: { deer_all: 'All deer', buck: 'Buck', doe: 'Doe', turkey: 'Turkey' }, cameras: [{ camera: 'cam-a', property_id: 1 }], visit_gap_minutes: 10 });
const night = () => {
  const doe = [[at('00:15'), at('00:24'), 4, 'cam-a', 3, 0.7, 'model', null, 5]];
  return season({ deer_all: doe, doe });
};
const PHOTOS = () => [ph(1, '00:15', l('doe')), ph(2, '00:17', l('doe', 2)), ph(3, '00:19', l('doe', 4)), ph(4, '00:21', l('doe')), ph(5, '00:24', l('doe'))];
/** Fix photo id to label, as the screen does. */
function fix(s: Season, photos: VisitPhoto[], id: number, label: string, group: any = 'deer', kind: string | null = null, card = dayUnits(s, D)[0]) {
  const visit: CardVisit = { card, photos, partial: false, allDeer: hasAllDeer(s, card) };
  const p = photos.find((x) => x.id === id)!;
  const before = p.labels;
  p.labels = fixedLabels(before, kind, { label, name: label[0].toUpperCase() + label.slice(1), group });
  return applyPhotoFix(s, visit, id, before, card.key);
}
const cards = (s: Season) => dayUnits(s, D).map((c) => [c.name, c.start.slice(11, 16), c.end.slice(11, 16), c.most, c.photos]);

test('the owner’s night: a buck in a doe visit makes it Buck + Doe; the does stay does', () => {
  const s = night();
  expect(cards(s)).toEqual([['Doe', '00:15', '00:24', 4, 5]]);
  const t = fix(s, PHOTOS(), 5, 'buck');
  expect(cards(t)).toEqual([['Buck + Doe', '00:15', '00:24', 4, 5]]);
  expect(t.log.doe).toMatchObject([{ start: at('00:15'), end: at('00:21'), most: 4, photos: 4, photo: 3, checked: false }]);
  expect(t.log.buck).toMatchObject([{ start: at('00:24'), most: 1, photos: 1, photo: 5, checked: true }]);
  expect(spottedOn(t, D).map((x) => [x.group, x.visits])).toEqual([['doe', 1], ['buck', 1]]);
  expect(dayUnits(t, D)[0].photo).toBe(5); // the one checked by eye is the visit's photo, as on the server
  expect(s.log.doe).toHaveLength(1); // the old log is kept, to go back to
  expect(s.log.buck).toBeUndefined();
});

test('a photo that wasn’t a deer leaves the visit; in the middle of a long one it splits it', () => {
  expect(cards(fix(night(), PHOTOS(), 5, 'none', 'none'))).toEqual([['Doe', '00:15', '00:21', 4, 4]]);
  expect(cards(fix(night(), PHOTOS(), 5, 'raccoon', 'animal'))).toEqual([['Doe', '00:15', '00:21', 4, 4], ['Raccoon', '00:24', '00:24', 1, 1]]);
  const doe = [[at('00:15'), at('00:33'), 1, 'cam-a', 1, 0.7, 'model', null, 3]];
  const s = season({ deer_all: doe, doe });
  const t = fix(s, [ph(1, '00:15', l('doe')), ph(2, '00:24', l('doe')), ph(3, '00:33', l('doe'))], 2, 'none', 'none');
  expect(cards(t)).toEqual([['Doe', '00:15', '00:15', 1, 1], ['Doe', '00:33', '00:33', 1, 1]]);
});

test('every photo fixed away: the visit goes; another animal’s visit there gets the photo and can lose it again', () => {
  const doe = [[at('08:00'), at('08:00'), 1, 'cam-a', 1, 0.7, 'model', null, 1]],
    turkey = [[at('08:02'), at('08:06'), 3, 'cam-a', 9, 0.9, 'model', null, 4]];
  const s = season({ deer_all: doe, doe, turkey }),
    photos = [ph(1, '08:00', l('doe'))],
    card = dayUnits(s, D)[0];
  const t = fix(s, photos, 1, 'turkey', 'animal');
  expect(cards(t)).toEqual([['Turkey', '08:00', '08:06', 3, 5]]);
  expect(cards(fix(t, photos, 1, 'doe', 'deer', null, card)).sort()).toEqual([['Doe', '08:00', '08:00', 1, 1], ['Turkey', '08:00', '08:06', 3, 4]]);
});

test('a doe-only list of a mixed visit: the bucks it doesn’t have stay', () => {
  const s = season({
    deer_all: [[at('06:00'), at('06:09'), 2, 'cam-a', 1, 0.9, 'model', null, 4]],
    buck: [[at('06:00'), at('06:03'), 1, 'cam-a', 1, 0.9, 'model', null, 2]],
    doe: [[at('06:05'), at('06:09'), 1, 'cam-a', 3, 0.7, 'model', null, 2]],
  });
  const card = { ...s.log.doe[0], group: 'doe', name: 'Doe', key: 'k', kinds: ['doe'] };
  expect(hasAllDeer(s, card)).toBe(false);
  const t = fix(s, [ph(3, '06:05', l('doe')), ph(4, '06:09', l('doe'))], 4, 'buck', 'deer', null, card);
  expect(t.log.buck).toMatchObject([{ start: at('06:00'), end: at('06:09'), photos: 3 }]);
  expect(t.log.doe).toMatchObject([{ end: at('06:05'), photos: 1 }]);
  expect(cards(t)).toEqual([['Buck + Doe', '06:00', '06:09', 2, 4]]);
});

test('one of two animals in a photo; how many; a label named like something every object has', () => {
  const two = [l('buck'), l('doe', 2)];
  const p = (label: string, group: any = 'deer', count?: number) => ({ label, name: label, group, count });
  expect(fixedLabels(two, 'buck', p('doe'))).toMatchObject([{ label: 'doe', count: 3, checked: true }]);
  expect(fixedLabels(two, null, p('fawn', 'deer', 1))).toMatchObject([{ label: 'fawn', count: 1 }]);
  expect(fixedLabels(two, 'doe', p('person', 'people'))).toEqual([l('buck')]);
  expect(fixedLabels([], null, p('buck'))).toMatchObject([{ label: 'buck', count: 1 }]);
  for (const odd of ['constructor', '__proto__', 'toString']) {
    const t = fix(night(), PHOTOS(), 5, odd, 'animal');
    expect(t.log[odd]).toHaveLength(1);
    expect(cards(t)).toHaveLength(2);
  }
});

test('without its photos, or only the card’s own, the log stays as it was', () => {
  const s = night(),
    card = dayUnits(s, D)[0];
  expect(applyPhotoFix(s, { card, photos: null, partial: false, allDeer: true }, 5, [], 'k')).toBe(s);
  expect(applyPhotoFix(s, { card, photos: [cardPhoto(card)], partial: true, allDeer: true }, 3, [], 'k')).toBe(s);
});

test('the server’s list: junk left out, one photo with two animals once, oldest first', () => {
  const rows = [null, 1, 'x', { photo_id: 2 }, { photo_id: 0, ts: at('01:00'), label: 'doe' }, { photo_id: null, ts: at('01:00'), label: 'doe' },
    { photo_id: 8, ts: at('02:00'), label: 'doe', count: 'x', confidence: null, id_source: 5 }, { photo_id: 7, ts: at('01:00'), label: 'doe', count: 2, confidence: 0.9, id_source: 'model', camera: 'cam-a' },
    { photo_id: 7, ts: at('01:00'), label: 'buck', count: 1, confidence: 1, id_source: 'user' }, { photo_id: 7, ts: at('01:00'), label: 'turkey', count: 1 }, { photo_id: 9, ts: '2026-13-45T99:00', label: 'doe' }];
  const got = normalizeVisitPhotos(rows, ['buck', 'doe', 'fawn', 'deer']);
  expect(got.map((p) => [p.id, p.labels.map((x) => `${x.label}${x.count}${x.checked ? '!' : ''}`).join()])).toEqual([[7, 'doe2,buck1!'], [8, 'doe1']]);
  const name = (x: string) => ({ buck: 'Buck', doe: 'Doe' })[x] ?? x;
  expect(got.map((p) => photoWords(p, name))).toEqual(['Doe + Buck', 'Maybe doe']);
  expect(photoWords({ ...got[0], labels: [], now: 'Not an animal' }, name)).toBe('Checked by you: not an animal');
  for (const junk of [null, undefined, {}, 'x']) expect(normalizeVisitPhotos(junk, ['doe'])).toEqual([]);
});

test('how many photos a visit has: only a real number is taken; an older server says none', () => {
  const row = (n?: unknown) => season({ doe: [[at('06:00'), at('06:01'), 1, 'cam-a', 1, 0.7, 'model', null, ...(n === undefined ? [] : [n])]] }).log.doe[0].photos;
  expect([row(), row(null), row('5'), row(0), row(2.5), row(5)]).toEqual([undefined, undefined, undefined, undefined, undefined, 5]);
});

test('only the small pictures in view', () => {
  expect(inView(0, 360, 60, 1000, 2)).toEqual([0, 8]);
  expect(inView(30000, 360, 60, 1000, 2)).toEqual([498, 508]);
  expect(inView(0, 360, 60, 3, 2)).toEqual([0, 3]);
});
