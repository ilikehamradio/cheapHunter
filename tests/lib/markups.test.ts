const mockShare = vi.fn(async (..._args: unknown[]) => {});
vi.mock('../../src/lib/platform/share', () => ({ shareFile: (...a: unknown[]) => mockShare(...a) }));

import { getDb } from '../../src/lib/db';
import * as m from '../../src/lib/markups';
import { files } from '../helpers/fakeFiles';

beforeEach(async () => {
  const db = await getDb();
  for (const t of ['waypoints', 'shapes', 'landowner_contacts', 'permission_docs', 'features', 'feature_tiles', 'tracks', 'track_points']) await db.run(`DELETE FROM ${t}`);
  mockShare.mockClear();
});

describe('waypoints', () => {
  test('add uses the icon’s label and color; list is newest first', async () => {
    const a = await m.addWaypoint(-89.26, 40.07, 'stand');
    await new Promise((r) => setTimeout(r, 5));
    const b = await m.addWaypoint(-89.75, 39.92, 'nope', 'Truck');
    const list = await m.listWaypoints();
    expect(list.map((w) => w.id)).toEqual([b, a]);
    expect(list[1]).toMatchObject({ icon: 'stand', color: '#8d5524', lat: 40.07, lon: -89.26 });
    expect(list[1].name).toMatch(/^Tree Stand /);
    expect(list[0]).toMatchObject({ name: 'Truck', icon: 'pin' }); // unknown icon falls back to pin
  });

  test('update and delete', async () => {
    const id = await m.addWaypoint(0, 0, 'camera');
    const w = (await m.getWaypoint(id))!;
    await m.updateWaypoint({ ...w, name: 'Creek cam', notes: 'SD card 12/1', photos: ['photos/x.jpg', 'photos/y.jpg'], lat: 1 });
    expect(await m.getWaypoint(id)).toMatchObject({ name: 'Creek cam', notes: 'SD card 12/1', photos: ['photos/x.jpg', 'photos/y.jpg'], lat: 1 });
    // the first photo is mirrored into the old column, for older app versions restoring a backup
    expect(await (await getDb()).first('SELECT photo FROM waypoints WHERE id = ?', id)).toEqual({ photo: 'photos/x.jpg' });
    await m.deleteWaypoint(id);
    expect(await m.getWaypoint(id)).toBeNull();
  });
});

describe('shapes', () => {
  test('save/list keeps coordinates; delete removes', async () => {
    await m.saveShape('North field', 'polygon', [[0, 0], [1, 0], [1, 1]]);
    const [s] = await m.listShapes();
    expect(s).toMatchObject({ name: 'North field', type: 'polygon', color: '#ffb300', coords: [[0, 0], [1, 0], [1, 1]] });
    await m.deleteShape(s.id);
    expect(await m.listShapes()).toEqual([]);
  });
});

describe('landowner contacts', () => {
  test('save upserts; status map drives parcel coloring', async () => {
    await m.saveContact({ feature_key: 'tn:1', owner: 'DOE', status: 'letter', phone: null, email: null, notes: 'mailed 12/6' });
    await m.saveContact({ feature_key: 'tn:1', owner: 'DOE', status: 'granted', phone: '931-555-0100', email: null, notes: 'ok for deer' });
    await m.saveContact({ feature_key: 'nc:2', owner: 'ROE', status: 'denied', phone: null, email: null, notes: null });
    expect(await m.getContact('tn:1')).toMatchObject({ status: 'granted', phone: '931-555-0100', notes: 'ok for deer' });
    expect(await m.contactStatusMap()).toEqual({ 'tn:1': 'granted', 'nc:2': 'denied' });
    expect(await m.getContact('none')).toBeNull();
  });

  test('listContacts joins parcel details and counts documents', async () => {
    const db = await getDb();
    await db.run(`INSERT INTO features (key, kind, source_id, acres, county, geom, minx, miny, maxx, maxy, updated) VALUES ('tn:1','parcel','tn',18.9,'Exampleton','{}',0,0,1,1,0)`);
    await m.saveContact({ feature_key: 'tn:1', owner: 'DOE', status: 'granted', phone: null, email: null, notes: null });
    files.set('file:///photo.jpg', 'img');
    await m.addPermissionDoc('tn:1', { uri: 'file:///photo.jpg', mime: 'image/jpeg' });
    await m.addPermissionDoc('tn:1', { uri: 'file:///photo.jpg', mime: 'image/jpeg' });
    const [c] = await m.listContacts();
    expect(c).toMatchObject({ feature_key: 'tn:1', acres: 18.9, county: 'Exampleton', docs: 2 });
  });
});

describe('permission documents', () => {
  beforeEach(() => {
    files.set('file:///cache/ImagePicker/abc.jpg', 'jpeg-bytes');
    files.set('file:///cache/DocumentPicker/slip.pdf', 'pdf-bytes');
  });

  test('copies the file into app storage and records it', async () => {
    const id = await m.addPermissionDoc('tn:1', { uri: 'file:///cache/ImagePicker/abc.jpg', mime: 'image/jpeg', name: 'abc.jpg' });
    const [d] = await m.listPermissionDocs('tn:1');
    expect(d).toMatchObject({ id, feature_key: 'tn:1', mime: 'image/jpeg', name: 'abc.jpg' });
    expect(d.uri).toBe(`permission/${id}.jpg`);
    expect(files.get(d.uri)).toBe('jpeg-bytes');
  });

  test('infers PDF from the extension and PNG from the mime type', async () => {
    const pdf = await m.addPermissionDoc('tn:1', { uri: 'file:///cache/DocumentPicker/slip.pdf' });
    files.set('file:///s.png', 'png');
    const png = await m.addPermissionDoc('tn:1', { uri: 'file:///s.png', mime: 'image/png' });
    const docs = await m.listPermissionDocs('tn:1');
    expect(docs.find((d) => d.id === pdf)).toMatchObject({ mime: 'application/pdf', uri: `permission/${pdf}.pdf` });
    expect(docs.find((d) => d.id === png)!.uri).toMatch(/\.png$/);
  });

  test('attaching to a parcel with no contact record creates one (Not contacted)', async () => {
    await m.addPermissionDoc('tn:9', { uri: 'file:///cache/ImagePicker/abc.jpg' });
    expect(await m.getContact('tn:9')).toMatchObject({ owner: null, status: 'none' }); // never prefilled from data
  });

  test('…but never overwrites an existing status', async () => {
    await m.saveContact({ feature_key: 'tn:1', owner: 'DOE', status: 'granted', phone: null, email: null, notes: null });
    await m.addPermissionDoc('tn:1', { uri: 'file:///cache/ImagePicker/abc.jpg' });
    expect((await m.getContact('tn:1'))!.status).toBe('granted');
  });

  test('documents are per parcel and newest first', async () => {
    const a = await m.addPermissionDoc('tn:1', { uri: 'file:///cache/ImagePicker/abc.jpg' });
    await new Promise((r) => setTimeout(r, 5));
    const b = await m.addPermissionDoc('tn:1', { uri: 'file:///cache/ImagePicker/abc.jpg' });
    await m.addPermissionDoc('nc:1', { uri: 'file:///cache/ImagePicker/abc.jpg' });
    expect((await m.listPermissionDocs('tn:1')).map((d) => d.id)).toEqual([b, a]);
  });

  test('delete removes the record and the stored file', async () => {
    await m.addPermissionDoc('tn:1', { uri: 'file:///cache/ImagePicker/abc.jpg' });
    const [d] = await m.listPermissionDocs('tn:1');
    await m.deletePermissionDoc(d);
    expect(await m.listPermissionDocs('tn:1')).toEqual([]);
    expect(files.has(d.uri)).toBe(false);
  });

  test('deleteContact removes the contact, its documents and files, and the parcel if no tile uses it', async () => {
    const db = await getDb();
    await db.run(`INSERT INTO features (key, kind, source_id, geom, minx, miny, maxx, maxy, updated) VALUES ('tn:1','parcel','tn','{}',0,0,1,1,0)`);
    await db.run(`INSERT INTO features (key, kind, source_id, geom, minx, miny, maxx, maxy, updated) VALUES ('tn:2','parcel','tn','{}',0,0,1,1,0)`);
    await db.run(`INSERT INTO feature_tiles (key, source_id, x, y) VALUES ('tn:2', 'tn', 1, 1)`);
    await m.saveContact({ feature_key: 'tn:1', owner: 'DOE', status: 'granted', phone: '931-555-0100', email: null, notes: 'ok' });
    await m.addPermissionDoc('tn:1', { uri: 'file:///cache/ImagePicker/abc.jpg' });
    await m.addPermissionDoc('tn:2', { uri: 'file:///cache/ImagePicker/abc.jpg' });
    const [d] = await m.listPermissionDocs('tn:1');

    await m.deleteContact('tn:1');
    await m.deleteContact('tn:2');
    expect(await m.getContact('tn:1')).toBeNull();
    expect(await m.listPermissionDocs('tn:1')).toEqual([]);
    expect(files.has(d.uri)).toBe(false);
    expect(await m.listContacts()).toEqual([]);
    // kept only for the contact: gone; still in a downloaded tile: kept
    expect(await db.first(`SELECT key FROM features WHERE key = 'tn:1'`)).toBeNull();
    expect(await db.first(`SELECT key FROM features WHERE key = 'tn:2'`)).toEqual({ key: 'tn:2' });
  });

  test('documents survive deleting the parcel’s land data', async () => {
    const db = await getDb();
    await m.addPermissionDoc('tn:1', { uri: 'file:///cache/ImagePicker/abc.jpg' });
    await db.run(`DELETE FROM features`);
    expect(await m.listPermissionDocs('tn:1')).toHaveLength(1);
  });

  test('share passes the stored file and its mime type', async () => {
    await m.addPermissionDoc('tn:1', { uri: 'file:///cache/DocumentPicker/slip.pdf' });
    const [d] = await m.listPermissionDocs('tn:1');
    await m.sharePermissionDoc(d);
    expect(mockShare).toHaveBeenCalledWith(d.uri, expect.objectContaining({ mime: 'application/pdf' }));
  });
});

describe('GPX export', () => {
  test('writes waypoints, tracks and areas as valid, escaped GPX and shares it', async () => {
    const db = await getDb();
    await m.addWaypoint(-89.26, 40.07, 'stand', 'Ridge <stand> & "blind"');
    await db.run(`INSERT INTO tracks (id, name, color, started) VALUES ('t1', 'Walk in', '#f00', 0)`);
    await db.run(`INSERT INTO track_points (track_id, t, lat, lon, alt) VALUES ('t1', 1000, 39.9, -89.7, 300.25), ('t1', 2000, 39.91, -89.71, NULL)`);
    await db.run(`INSERT INTO tracks (id, name, color, started) VALUES ('t2', 'Empty', '#f00', 0)`);
    await m.saveShape('Field', 'polygon', [[0, 0], [1, 0], [1, 1]]);

    await m.exportGpx();
    expect(mockShare).toHaveBeenCalledWith(expect.stringMatching(/^exports\/cheap-hunter-\d{4}-\d{2}-\d{2}\.gpx$/), expect.objectContaining({ mime: 'application/gpx+xml' }));
    const gpx = String(files.get(mockShare.mock.calls[0][0] as string));

    expect(gpx).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<gpx version="1.1"/);
    expect(gpx).toContain('<name>Ridge &lt;stand&gt; &amp; &quot;blind&quot;</name>');
    expect(gpx).toContain('<sym>Tree Stand</sym>');
    expect(gpx).toContain('<trkpt lat="39.9" lon="-89.7"><ele>300.3</ele><time>1970-01-01T00:00:01.000Z</time></trkpt>');
    expect(gpx).toContain('<trkpt lat="39.91" lon="-89.71"><time>');
    expect(gpx).not.toContain('<name>Empty</name>'); // tracks with no points are skipped
    // polygons are closed back to their first point
    expect(gpx.match(/<rtept lat="0" lon="0"\/>/g)).toHaveLength(2);
    expect(gpx.trim().endsWith('</gpx>')).toBe(true);
    expect(gpx.match(/<wpt /g)).toHaveLength(1);
  });
});

describe('GPX export: game', () => {
  const gpxOf = async () => {
    await m.exportGpx();
    return String(files.get(mockShare.mock.calls.at(-1)![0] as string));
  };
  const wpt = (gpx: string, name: string) => gpx.split('</wpt>').find((l) => l.includes(`<name>${name}</name>`))!;

  test('the game summary goes in <desc> above the notes; harvest details never do', async () => {
    const base = (icon: string, name: string) => m.draftWaypoint(-89.8, 39.9, icon, name);
    await m.insertWaypoint({
      ...base('harvest', 'Buck'), notes: 'Ridge & creek', game: 'deer', gameSubtype: 'buck',
      weapon: 'other', weaponOther: 'Atlatl', antlerPoints: 8, weight: 180, weightUnit: 'lb',
    });
    await m.insertWaypoint({ ...base('sighting', 'Cat'), game: 'other', gameOther: 'Bobcat <big>' });
    await m.insertWaypoint({ ...base('harvest', 'Plain harvest'), notes: 'just notes' });
    await m.insertWaypoint({ ...base('stand', 'Stand'), notes: 'east wind', game: 'deer' }); // not a game type
    await m.insertWaypoint(base('camera', 'Bare'));
    const gpx = await gpxOf();
    expect(wpt(gpx, 'Buck')).toContain('<desc>Harvest · Deer · Buck\nRidge &amp; creek</desc><sym>Harvest</sym>');
    expect(wpt(gpx, 'Cat')).toContain('<desc>Sighting · Other: Bobcat &lt;big&gt;</desc>');
    expect(wpt(gpx, 'Plain harvest')).toContain('<desc>just notes</desc>');
    expect(wpt(gpx, 'Stand')).toContain('<desc>east wind</desc>');
    expect(wpt(gpx, 'Bare')).not.toContain('<desc>');
    expect(gpx).not.toMatch(/Atlatl|180|8 points|points|Rifle|weight/i);
  });
});

test('deleting a waypoint deletes all its photos', async () => {
  const id = await m.addWaypoint(0, 0);
  const w = (await m.getWaypoint(id))!;
  await m.updateWaypoint({ ...w, photos: ['photos/a1.jpg', 'photos/a2.jpg'] });
  files.set('photos/a1.jpg', new Uint8Array([1]));
  files.set('photos/a2.jpg', new Uint8Array([2]));
  await m.deleteWaypoint(id);
  expect(files.has('photos/a1.jpg')).toBe(false);
  expect(files.has('photos/a2.jpg')).toBe(false);
});

test('a waypoint from before several photos reads its single photo', async () => {
  const db = await getDb();
  await db.run(`INSERT INTO waypoints (id, name, icon, color, lat, lon, photo, created) VALUES ('old', 'Old', 'pin', '#000', 0, 0, 'photos/old.jpg', 1)`);
  expect((await m.getWaypoint('old'))!.photos).toEqual(['photos/old.jpg']);
  expect(m.parsePhotos('not json', 'photos/p.jpg')).toEqual(['photos/p.jpg']);
  expect(m.parsePhotos(null, null)).toEqual([]);
});

test('deleting a waypoint also deletes its photo, and only its own', async () => {
  const a = await m.addWaypoint(-89.8, 39.9, 'stand', 'A');
  const b = await m.addWaypoint(-89.81, 39.91, 'stand', 'B');
  const db = await getDb();
  await db.run('UPDATE waypoints SET photo = ? WHERE id = ?', `photos/${a}.jpg`, a);
  await db.run('UPDATE waypoints SET photo = ? WHERE id = ?', `photos/${b}.jpg`, b);
  files.set(`photos/${a}.jpg`, new Uint8Array([1]));
  files.set(`photos/${b}.jpg`, new Uint8Array([2]));
  await m.deleteWaypoint(a);
  expect((await m.listWaypoints()).map((w) => w.name)).toEqual(['B']);
  expect(files.has(`photos/${a}.jpg`)).toBe(false);
  expect(files.has(`photos/${b}.jpg`)).toBe(true);
});

test('a draft waypoint is not saved until insertWaypoint', async () => {
  const d = m.draftWaypoint(-89.8, 39.9);
  expect(d.name).toMatch(/^Pin /);
  expect(await m.listWaypoints()).toEqual([]);
  await m.insertWaypoint({ ...d, name: 'Ridge stand', icon: 'stand' });
  expect((await m.listWaypoints()).map((w) => [w.id, w.name, w.icon])).toEqual([[d.id, 'Ridge stand', 'stand']]);
});

describe('game and harvest details', () => {
  const harvest = { game: 'deer', gameSubtype: 'buck', gameOther: null, weapon: 'bow', weaponOther: null, antlerPoints: 8, weight: 180, weightUnit: 'lb' as const };

  test('a new spot has none; a harvest saves and reads them back', async () => {
    const w = m.draftWaypoint(-89.8, 39.9, 'harvest', 'Opening day');
    expect(w).toMatchObject({ game: null, gameSubtype: null, weapon: null, antlerPoints: null, weight: null, weightUnit: null });
    await m.insertWaypoint({ ...w, ...harvest });
    expect(await m.getWaypoint(w.id)).toMatchObject(harvest);
    expect((await m.listWaypoints())[0]).toMatchObject(harvest);
  });

  test('changing the type clears what it no longer uses when saved', async () => {
    const w = { ...m.draftWaypoint(0, 0, 'harvest'), ...harvest };
    await m.insertWaypoint(w);
    await m.updateWaypoint({ ...w, icon: 'sighting' });
    expect(await m.getWaypoint(w.id)).toMatchObject({ game: 'deer', gameSubtype: 'buck', weapon: null, antlerPoints: null, weight: null, weightUnit: null });
    await m.updateWaypoint({ ...w, icon: 'stand' });
    expect(await (await getDb()).first('SELECT game, game_subtype, weapon, antler_points, weight, weight_unit FROM waypoints WHERE id = ?', w.id)).toEqual({
      game: null, game_subtype: null, weapon: null, antler_points: null, weight: null, weight_unit: null,
    });
  });

  test('a doe never keeps antler points', async () => {
    const w = { ...m.draftWaypoint(0, 0, 'harvest'), ...harvest, gameSubtype: 'doe' };
    await m.insertWaypoint(w);
    expect(await m.getWaypoint(w.id)).toMatchObject({ gameSubtype: 'doe', antlerPoints: null, weight: 180 });
  });

  test('an "Other" weapon name is saved, and cleared when the weapon or type changes', async () => {
    const w = { ...m.draftWaypoint(0, 0, 'harvest'), ...harvest, weapon: 'other', weaponOther: 'Atlatl' };
    await m.insertWaypoint(w);
    expect(await m.getWaypoint(w.id)).toMatchObject({ weapon: 'other', weaponOther: 'Atlatl' });
    await m.updateWaypoint({ ...w, weapon: 'bow' });
    expect(await (await getDb()).first('SELECT weapon, weapon_other FROM waypoints WHERE id = ?', w.id)).toEqual({ weapon: 'bow', weapon_other: null });
    await m.updateWaypoint({ ...w, icon: 'sighting' });
    expect(await (await getDb()).first('SELECT weapon, weapon_other FROM waypoints WHERE id = ?', w.id)).toEqual({ weapon: null, weapon_other: null });
  });

  test('search matches name, notes, game, subtype and the Other game, any case; not harvest details', () => {
    const s = { ...m.draftWaypoint(0, 0, 'harvest', 'Opening day'), notes: 'Creek bottom', ...harvest, weapon: 'other', weaponOther: 'Atlatl' };
    for (const q of ['opening', 'CREEK', 'deer', 'Buck', ' bUcK ']) expect(m.spotMatches(s, q), q).toBe(true);
    for (const q of ['turkey', 'doe', 'atlatl', 'bow', '180', '', '  ']) expect(m.spotMatches(s, q), q).toBe(false);
    const cat = { ...m.draftWaypoint(0, 0, 'sighting', 'Spot 3'), game: 'other', gameOther: 'Bobcat' };
    expect(m.spotMatches(cat, 'bobcat')).toBe(true);
    expect(m.spotMatches({ ...m.draftWaypoint(0, 0, 'waterfowl' as string, 'W'), icon: 'sighting', game: 'waterfowl', gameSubtype: 'goose' }, 'GOOSE')).toBe(true);
    // a game left on a type that doesn't use it is not searched
    expect(m.spotMatches({ ...s, icon: 'stand' }, 'buck')).toBe(false);
  });

  test('the list label shows the game: "Harvest · Deer · Buck"', () => {
    expect(m.spotTypeLabel({ icon: 'harvest', ...harvest })).toBe('Harvest · Deer · Buck');
    expect(m.spotTypeLabel({ icon: 'sighting', game: 'turkey' })).toBe('Sighting · Turkey');
    expect(m.spotTypeLabel({ icon: 'harvest' })).toBe('Harvest');
    // leftover values on another type are never shown
    expect(m.spotTypeLabel({ icon: 'stand', ...harvest })).toBe('Tree Stand');
  });

  test('rows written by hand (or an older version) with odd values read back cleaned', async () => {
    const db = await getDb();
    await db.run(
      `INSERT INTO waypoints (id, name, icon, color, lat, lon, created, game, game_subtype, weapon, antler_points, weight, weight_unit)
       VALUES ('x', 'X', 'sighting', '#000', 0, 0, 0, 'deer', 'buck', 'rifle', 10, 150, 'stone')`,
    );
    expect(await m.getWaypoint('x')).toMatchObject({ game: 'deer', gameSubtype: 'buck', weapon: null, antlerPoints: null, weight: null, weightUnit: null });
  });
});

describe('harvest date and time taken', () => {
  const taken = new Date(2026, 10, 14, 6, 42).getTime();
  const day = (t: number) => new Date(t).toLocaleDateString([], { dateStyle: 'medium' });

  test('a new Harvest spot is taken "now" (its created time); other new spots have none', () => {
    const before = Date.now();
    const h = m.draftWaypoint(-89.8, 39.9, 'harvest', 'H');
    expect(h.takenAt).toBe(h.created);
    expect(h.takenAt!).toBeGreaterThanOrEqual(before);
    for (const icon of ['pin', 'sighting', 'stand']) expect(m.draftWaypoint(-89.8, 39.9, icon).takenAt).toBeNull();
  });

  test('saved and read back; a changed value is kept; cleared when the type stops being Harvest', async () => {
    const w = { ...m.draftWaypoint(-89.8, 39.9, 'harvest', 'H'), takenAt: taken };
    await m.insertWaypoint(w);
    expect((await m.getWaypoint(w.id))!.takenAt).toBe(taken);
    await m.updateWaypoint({ ...w, takenAt: taken + 3600e3 });
    expect((await m.getWaypoint(w.id))!.takenAt).toBe(taken + 3600e3);
    await m.updateWaypoint({ ...w, takenAt: null }); // the user can clear it
    expect((await m.getWaypoint(w.id))!.takenAt).toBeNull();
    for (const icon of ['sighting', 'stand']) {
      await m.updateWaypoint({ ...w, icon });
      expect(await (await getDb()).first('SELECT taken_at FROM waypoints WHERE id = ?', w.id)).toEqual({ taken_at: null });
    }
  });

  test('summary for the list and the marker: "Harvest · Deer · Buck · Nov 14, 2026"', () => {
    expect(m.spotSummary({ icon: 'harvest', game: 'deer', gameSubtype: 'buck', takenAt: taken })).toBe(`Harvest · Deer · Buck · ${day(taken)}`);
    expect(m.spotSummary({ icon: 'harvest', takenAt: taken })).toBe(`Harvest · ${day(taken)}`);
    expect(m.spotSummary({ icon: 'harvest', game: 'deer', takenAt: null })).toBe('Harvest · Deer');
    // a time left on another type is never shown
    expect(m.spotSummary({ icon: 'sighting', game: 'deer', takenAt: taken })).toBe('Sighting · Deer');
    expect(m.spotSummary({ icon: 'stand', takenAt: taken })).toBe('Tree Stand');
  });

  test('a list row shows one date: the date taken, or the date marked when there is none', () => {
    const created = new Date(2026, 10, 20, 12, 0).getTime();
    const row = (o: Partial<m.Waypoint>) => m.spotListLine({ icon: 'harvest', created, ...o }, '0.3 mi N');
    expect(row({ game: 'deer', gameSubtype: 'buck', takenAt: taken })).toBe(`Harvest · Deer · Buck · ${day(taken)} · 0.3 mi N`);
    // an older harvest: not set, so the row keeps the date marked, as before
    expect(row({ game: 'deer', takenAt: null })).toBe(`Harvest · Deer · 0.3 mi N · ${new Date(created).toLocaleDateString()}`);
    expect(row({ icon: 'stand', takenAt: taken })).toBe(`Tree Stand · 0.3 mi N · ${new Date(created).toLocaleDateString()}`);
  });

  test('not in GPX and not searched', async () => {
    const w = { ...m.draftWaypoint(-89.8, 39.9, 'harvest', 'Buck'), game: 'deer', takenAt: taken, created: Date.UTC(2026, 10, 20, 12) };
    await m.insertWaypoint(w);
    await m.exportGpx();
    const gpx = String(files.get(mockShare.mock.calls.at(-1)![0] as string));
    expect(gpx).toContain('<time>2026-11-20T12:00:00.000Z</time>'); // the date marked, as before
    expect(gpx).toContain('<desc>Harvest · Deer</desc>');
    expect(gpx).not.toContain(new Date(taken).toISOString());
    expect(gpx).not.toContain(day(taken));
    expect(gpx).not.toMatch(/Taken/);
    expect(m.spotMatches(w, day(taken))).toBe(false);
    expect(m.spotMatches(w, 'Nov')).toBe(false);
  });
});

describe('one track or area as GPX, and renaming an area (A18)', () => {
  test('shareTrackGpx has only that track; shareShapeGpx only that route; renameShape trims and ignores blanks', async () => {
    const db = await getDb();
    await db.run(`INSERT INTO tracks (id, name, color, started) VALUES ('t1', 'Walk in, Nov 14', '#f00', 0), ('t2', 'Other', '#f00', 0)`);
    await db.run(`INSERT INTO track_points (track_id, t, lat, lon) VALUES ('t1', 1000, 33.3, -108.45), ('t2', 1000, 33.31, -108.46)`);
    await m.addWaypoint(-108.45, 33.3, 'stand', 'Not in it');
    const [t1] = (await (await import('../../src/lib/tracking')).listTracks()).filter((t) => t.id === 't1');
    const gpx = await m.shareTrackGpx(t1);
    expect(mockShare.mock.calls.at(-1)![0]).toBe('exports/walk-in-nov-14.gpx');
    expect(gpx).toContain('<name>Walk in, Nov 14</name>');
    expect(gpx).not.toContain('Other');
    expect(gpx).not.toContain('<wpt');

    await m.saveShape('Food plot', 'polygon', [[0, 0], [1, 0], [1, 1]]);
    let [s] = await m.listShapes();
    await m.renameShape(s.id, '  North plot  ');
    await m.renameShape(s.id, '   ');
    [s] = await m.listShapes();
    expect(s.name).toBe('North plot');
    const r = await m.shareShapeGpx(s);
    expect(r).toContain('<rte><name>North plot</name>');
    expect(r).not.toContain('<trk>');
  });
});
