const mockShare = vi.fn(async (..._args: unknown[]) => {});
vi.mock('../../src/lib/platform/share', () => ({ shareFile: (...a: unknown[]) => mockShare(...a) }));

import { getDb } from '../../src/lib/db';
import * as m from '../../src/lib/markups';
import { files } from '../helpers/fakeFiles';

beforeEach(async () => {
  const db = await getDb();
  for (const t of ['waypoints', 'shapes', 'landowner_contacts', 'permission_docs', 'features', 'tracks', 'track_points']) await db.run(`DELETE FROM ${t}`);
  mockShare.mockClear();
});

describe('waypoints', () => {
  test('add uses the icon’s label and color; list is newest first', async () => {
    const a = await m.addWaypoint(-84.86, 36.07, 'stand');
    await new Promise((r) => setTimeout(r, 5));
    const b = await m.addWaypoint(-85.35, 35.92, 'nope', 'Truck');
    const list = await m.listWaypoints();
    expect(list.map((w) => w.id)).toEqual([b, a]);
    expect(list[1]).toMatchObject({ icon: 'stand', color: '#8d5524', lat: 36.07, lon: -84.86 });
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
    await m.addWaypoint(-84.86, 36.07, 'stand', 'Ridge <stand> & "blind"');
    await db.run(`INSERT INTO tracks (id, name, color, started) VALUES ('t1', 'Walk in', '#f00', 0)`);
    await db.run(`INSERT INTO track_points (track_id, t, lat, lon, alt) VALUES ('t1', 1000, 35.9, -85.3, 300.25), ('t1', 2000, 35.91, -85.31, NULL)`);
    await db.run(`INSERT INTO tracks (id, name, color, started) VALUES ('t2', 'Empty', '#f00', 0)`);
    await m.saveShape('Field', 'polygon', [[0, 0], [1, 0], [1, 1]]);

    await m.exportGpx();
    expect(mockShare).toHaveBeenCalledWith(expect.stringMatching(/^exports\/cheap-hunter-\d{4}-\d{2}-\d{2}\.gpx$/), expect.objectContaining({ mime: 'application/gpx+xml' }));
    const gpx = String(files.get(mockShare.mock.calls[0][0] as string));

    expect(gpx).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<gpx version="1.1"/);
    expect(gpx).toContain('<name>Ridge &lt;stand&gt; &amp; &quot;blind&quot;</name>');
    expect(gpx).toContain('<sym>Tree Stand</sym>');
    expect(gpx).toContain('<trkpt lat="35.9" lon="-85.3"><ele>300.3</ele><time>1970-01-01T00:00:01.000Z</time></trkpt>');
    expect(gpx).toContain('<trkpt lat="35.91" lon="-85.31"><time>');
    expect(gpx).not.toContain('<name>Empty</name>'); // tracks with no points are skipped
    // polygons are closed back to their first point
    expect(gpx.match(/<rtept lat="0" lon="0"\/>/g)).toHaveLength(2);
    expect(gpx.trim().endsWith('</gpx>')).toBe(true);
    expect(gpx.match(/<wpt /g)).toHaveLength(1);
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
  const a = await m.addWaypoint(-85.4, 35.9, 'stand', 'A');
  const b = await m.addWaypoint(-85.41, 35.91, 'stand', 'B');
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
  const d = m.draftWaypoint(-85.4, 35.9);
  expect(d.name).toMatch(/^Pin /);
  expect(await m.listWaypoints()).toEqual([]);
  await m.insertWaypoint({ ...d, name: 'Ridge stand', icon: 'stand' });
  expect((await m.listWaypoints()).map((w) => [w.id, w.name, w.icon])).toEqual([[d.id, 'Ridge stand', 'stand']]);
});
