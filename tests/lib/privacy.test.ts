/**
 * Private land is property lines only: no owner information is ever requested, stored or kept,
 * from any layer (built-in or user-added), and data older versions stored is erased
 * (purgePrivateData). Real SQL against node:sqlite.
 */
import * as db from '../../src/lib/db';
import { normalize } from '../../src/lib/landData';
import { inNewJersey, isNewJerseyParcel } from '../../src/lib/newJersey';
import * as privacy from '../../src/lib/privacy';
import { BUILTIN_SOURCES, NJ_WITHHELD, outFieldsFor, sourceSummary, type DataSource } from '../../src/lib/sources';

const src = (id: string) => BUILTIN_SOURCES.find((s) => s.id === id)!;
const nj = src('nj');
const square = (x: number, y: number, d = 0.001): GeoJSON.Polygon => ({
  type: 'Polygon',
  coordinates: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]],
});
const FORBIDDEN = { owner: '', owner2: '', mail: '', site: '', value: null, legal: '' };

/** A record holding every field the source maps, plus every kind of owner field a layer might send. */
function fakeRecord(s: DataSource): Record<string, unknown> {
  const p: Record<string, unknown> = {
    OBJECTID: 1, objectid: 1, OWNER: 'DOE JOHN', OWNER_NAME: 'DOE JOHN', OWNER2: 'DOE MARY', ownname: 'DOE JOHN',
    MAIL_ADDR: '123 EXAMPLE RD', MAILING_ADDRESS: '123 EXAMPLE RD, ANYTOWN, NJ 00000', SITUS_ADDR: '456 SAMPLE LN', SITE_ADDR: '456 SAMPLE LN',
    TOTAL_VALUE: 250000, LEGAL_DESC: 'LOT 4 BLOCK 2', OWNER_AGE_65: 'Y', SALE_PRICE: 90000,
  };
  const f = s.fields as Record<string, unknown>;
  for (const v of Object.values(f)) for (const n of Array.isArray(v) ? v : [v]) if (typeof n === 'string') p[n] = `VAL_${n}`;
  for (const n of s.extraFields ?? []) p[n] = `VAL_${n}`;
  if (f.acres) p[f.acres as string] = 12.5;
  if (s.recordLinkField) p[s.recordLinkField] = 'https://records.example.gov/parcel/1';
  return p;
}
const inside = (s: DataSource) => square((s.bbox[0] + s.bbox[2]) / 2, (s.bbox[1] + s.bbox[3]) / 2);

describe('every built-in parcel source', () => {
  const parcels = BUILTIN_SOURCES.filter((s) => s.kind === 'parcel');

  test.each(parcels.map((s) => [s.id, s] as const))('%s: normalize keeps no owner, address, value or legal description', (_id, s) => {
    const n = normalize(s, { type: 'Feature', id: 1, properties: fakeRecord(s), geometry: inside(s) })!;
    expect(n).toMatchObject(FORBIDDEN);
    // attrs: nothing, or the record link alone
    const keys = Object.keys(n.attrs);
    expect(keys.length).toBeLessThanOrEqual(1);
    if (keys.length) {
      expect(keys).toEqual([s.recordLinkField]);
      expect(n.attrs[s.recordLinkField!]).toMatch(/^https?:\/\//);
    }
    expect(JSON.stringify(n)).not.toMatch(/DOE|EXAMPLE RD|SAMPLE LN|250000|LOT 4|OWNER_AGE/);
  });

  test.each(parcels.map((s) => [s.id, s] as const))('%s: asks the server for no owner fields', (_id, s) => {
    const fields = outFieldsFor(s);
    const allowed = [s.idField ?? 'OBJECTID', s.fields.parcelId, s.fields.county, s.fields.acres, s.fields.sqft, s.recordLinkField];
    expect(fields.every((f) => allowed.includes(f))).toBe(true);
    expect(fields).not.toContain('*');
  });

  test('summaries never promise owner information', () => {
    for (const s of parcels) expect(sourceSummary(s)).not.toMatch(/owner|mailing/i);
  });
});

describe('record links', () => {
  test('a record link that is not a web address is dropped', () => {
    const tn = src('tn');
    const n = normalize(tn, { type: 'Feature', id: 1, properties: { LINK_TPAD: 'javascript:alert(1)', PARCELID: '1' }, geometry: inside(tn) })!;
    expect(n.attrs).toEqual({});
  });
});

describe('inNewJersey', () => {
  test.each([
    ['Trenton', -74.76, 40.22, true],
    ['Pine Barrens', -74.5, 39.8, true],
    ['High Point', -74.66, 41.3, true],
    ['Cape May', -74.9, 38.95, true],
    ['Philadelphia, PA', -75.16, 39.95, false],
    ['Manhattan, NY', -73.97, 40.78, false],
    ['Staten Island, NY', -74.15, 40.58, false],
    ['Wilmington, DE', -75.55, 39.74, false],
    ['Easton, PA', -75.25, 40.69, false],
    ['Memphis, TN', -90.05, 35.15, false],
  ])('%s', (_name, lon, lat, isIn) => expect(inNewJersey(lon, lat)).toBe(isIn));
});

describe('New Jersey', () => {
  const NJ_RECORD = { OBJECTID: 7, OWNER_NAME: 'DOE JOHN', PAMS_PIN: '1101_1_2', COUNTY: 'MERCER', NET_VALUE: 250000 };

  test("the state layer requests nothing but the record id and keeps only shape and acres", () => {
    expect(outFieldsFor(nj)).toEqual(['OBJECTID']);
    const n = normalize(nj, { type: 'Feature', id: 7, properties: NJ_RECORD, geometry: square(-74.5, 39.8) })!;
    expect(n).toMatchObject({ ...FORBIDDEN, parcelNo: '', county: '', attrs: {} });
    expect(n.acres).toBeGreaterThan(0);
  });

  const custom: DataSource = {
    id: 'custom-mercer', name: 'Mercer County', kind: 'parcel', url: 'https://x/FeatureServer/0', coverage: 'Custom', bbox: [-75.6, 38.9, -73.8, 41.4],
    fields: { parcelId: 'PIN', county: 'COUNTY', acres: 'ACRES' }, recordLinkField: 'LINK', attribution: 'x', custom: true,
  };

  test('a user-added layer gets the same treatment inside New Jersey', () => {
    const p = { PIN: '1101_1_2', COUNTY: 'MERCER', ACRES: 5, LINK: 'https://x.gov/1', OWNER: 'DOE JOHN' };
    const n = normalize(custom, { type: 'Feature', id: 1, properties: p, geometry: square(-74.76, 40.22) })!;
    expect(n).toMatchObject({ ...FORBIDDEN, parcelNo: '', county: '', attrs: {} });
    // across the river in Pennsylvania: parcel ID, county and link stay, the owner never does
    const pa = normalize(custom, { type: 'Feature', id: 2, properties: p, geometry: square(-75.16, 39.95) })!;
    expect(pa).toMatchObject({ ...FORBIDDEN, parcelNo: '1101_1_2', county: 'MERCER', attrs: { LINK: 'https://x.gov/1' } });
  });

  test('public land in New Jersey is still shown', () => {
    const n = normalize(src('padus'), {
      type: 'Feature', id: 3, geometry: square(-74.5, 39.8),
      properties: { Own_Name: 'STAT', Mang_Name: 'SDNR', Mang_Type: 'STAT', Unit_Nm: 'Wharton State Forest' },
    })!;
    expect(n.unitName).toBe('Wharton State Forest');
  });

  test('isNewJerseyParcel and the explanation', () => {
    const row = { kind: 'parcel', source_id: 'nc', minx: -74.77, miny: 40.21, maxx: -74.75, maxy: 40.23 };
    expect(isNewJerseyParcel(row)).toBe(true);
    expect(isNewJerseyParcel({ ...row, kind: 'public' })).toBe(false);
    expect(isNewJerseyParcel({ ...row, source_id: 'nj', minx: 0, miny: 0, maxx: 0, maxy: 0 })).toBe(true);
    expect(isNewJerseyParcel({ ...row, minx: -88.9, miny: 35.4, maxx: -88.8, maxy: 35.5 })).toBe(false);
    expect(nj.withheld).toBe(NJ_WITHHELD);
    expect(NJ_WITHHELD).toMatch(/Daniel’s Law/);
    expect(NJ_WITHHELD).toMatch(/never stores or shows who owns private land/);
  });
});

describe('privacy.ts', () => {
  test('only the contact address is left', () => {
    expect(Object.keys(privacy)).toEqual(['PRIVACY_EMAIL']);
    expect(privacy.PRIVACY_EMAIL).toMatch(/@/);
  });
});

describe('purgePrivateData erases what older versions saved', () => {
  const poly = (x: number, y: number) => JSON.stringify(square(x, y));
  async function insert(key: string, source: string, x: number, y: number, extra: { kind?: string; attrs?: object; owner?: string } = {}) {
    const conn = await db.getDb();
    await conn.run(
      `INSERT INTO features (key, kind, source_id, owner, owner2, mail, site, acres, parcel_no, county, value, legal, cls, unit_name, attrs, geom, minx, miny, maxx, maxy, updated)
       VALUES (?, ?, ?, ?, 'C/O MARY', '123 EXAMPLE RD, ANYTOWN, NJ 00000', '456 SAMPLE LN', 10, 'P-1', 'Mercer', 250000, 'LOT 4', 'private', ?, ?, ?, ?, ?, ?, ?, 0)`,
      key, extra.kind ?? 'parcel', source, extra.owner ?? 'DOE JOHN', extra.kind === 'public' ? 'Wharton SF' : null,
      JSON.stringify(extra.attrs ?? { OWNER: 'DOE JOHN', OWNER_AGE_65: 'Y' }), poly(x, y), x, y, x + 0.001, y + 0.001,
    );
  }
  const row = async (key: string) => (await db.getDb()).first(`SELECT * FROM features WHERE key = ?`, key);

  test('nulls owner data everywhere, keeps parcel ID/county/record link, strips New Jersey to the shape', async () => {
    const conn = await db.getDb();
    await insert('tn:1', 'tn', -88.8, 35.4, { attrs: { OWNER: 'DOE JOHN', LINK_TPAD: 'https://assessment.cot.tn.gov/1' } });
    await insert('nc:1', 'nc', -79.6, 35.6);
    await insert('nj:1', 'nj', -74.5, 39.8);
    await insert('custom-x:1', 'custom-x', -74.76, 40.22); // user layer, in New Jersey
    await insert('custom-x:2', 'custom-x', -75.16, 39.95, { attrs: { LINK: 'https://x.gov/2', OWNER: 'A' } }); // Philadelphia
    await insert('padus:1', 'padus', -74.5, 39.8, { kind: 'public', owner: 'New Jersey DEP', attrs: { Unit_Nm: 'Wharton SF' } });
    await conn.run(`INSERT INTO custom_sources (id, json) VALUES ('custom-x', ?)`, JSON.stringify({ id: 'custom-x', kind: 'parcel', fields: { owner: ['OWNER'] }, recordLinkField: 'LINK' }));
    await conn.run(`INSERT INTO landowner_contacts (feature_key, owner, status, updated) VALUES ('tn:1', 'Doe John', 'granted', 0)`); // copied from data
    await conn.run(`INSERT INTO landowner_contacts (feature_key, owner, status, updated) VALUES ('nc:1', 'Bob next door', 'none', 0)`); // typed by the user
    await conn.run(`DELETE FROM kv WHERE k = ?`, db.LINES_ONLY_KV);

    await db.purgePrivateData(conn);

    const gone = { owner: null, owner2: null, mail: null, site: null, value: null, legal: null };
    expect(await row('tn:1')).toMatchObject({ ...gone, parcel_no: 'P-1', county: 'Mercer', acres: 10, attrs: JSON.stringify({ LINK_TPAD: 'https://assessment.cot.tn.gov/1' }) });
    expect(await row('nc:1')).toMatchObject({ ...gone, parcel_no: 'P-1', attrs: '{}' });
    expect(await row('nj:1')).toMatchObject({ ...gone, parcel_no: null, county: null, attrs: '{}' });
    expect(await row('custom-x:1')).toMatchObject({ ...gone, parcel_no: null, county: null, attrs: '{}' });
    expect(await row('custom-x:2')).toMatchObject({ ...gone, parcel_no: 'P-1', attrs: JSON.stringify({ LINK: 'https://x.gov/2' }) });
    // public land is untouched
    expect(await row('padus:1')).toMatchObject({ owner: 'New Jersey DEP', unit_name: 'Wharton SF', attrs: JSON.stringify({ Unit_Nm: 'Wharton SF' }) });
    const contacts = await conn.all(`SELECT feature_key, owner FROM landowner_contacts ORDER BY feature_key`);
    expect(contacts).toEqual([{ feature_key: 'nc:1', owner: 'Bob next door' }, { feature_key: 'tn:1', owner: null }]);
    expect(await conn.first(`SELECT v FROM kv WHERE k = ?`, db.LINES_ONLY_KV)).toEqual({ v: '1' });
  });

  test('runs once: later start-ups only read the flag', async () => {
    const conn = await db.getDb(); // getDb already ran the full purge on this fresh database
    expect(await conn.first(`SELECT v FROM kv WHERE k = ?`, db.LINES_ONLY_KV)).toEqual({ v: '1' });
    await insert('tn:2', 'tn', -88.8, 35.4);
    await conn.run(`INSERT INTO landowner_contacts (feature_key, owner, status, updated) VALUES ('tn:2', 'DOE JOHN', 'none', 0)`);
    await db.purgePrivateData(conn); // no-op
    expect(await row('tn:2')).toMatchObject({ owner: 'DOE JOHN' });
    expect(await conn.first(`SELECT owner FROM landowner_contacts`)).toEqual({ owner: 'DOE JOHN' });
    await db.purgePrivateData(conn, { force: true }); // e.g. after restoring a backup
    expect(await row('tn:2')).toMatchObject({ owner: null, mail: null });
    expect(await conn.first(`SELECT owner FROM landowner_contacts`)).toEqual({ owner: null });
  });

  test('a database from an older version is cleaned when it is opened', async () => {
    const conn = await db.getDb();
    await insert('tn:3', 'tn', -88.8, 35.4);
    await conn.run(`DELETE FROM kv WHERE k = ?`, db.LINES_ONLY_KV);
    db.resetDbForTests(); // re-open the same database, as at the next start-up
    await db.getDb();
    expect(await row('tn:3')).toMatchObject({ owner: null, owner2: null, mail: null, site: null, value: null, legal: null, attrs: '{}' });
  });

  test('the flag is versioned: a phone that only ran the first purge runs the full purge again', async () => {
    expect(db.LINES_ONLY_KV).toBe('privacy:lines-only:v2');
    const conn = await db.getDb();
    await insert('tn:4', 'tn', -88.8, 35.4);
    await conn.run(`DELETE FROM kv WHERE k = ?`, db.LINES_ONLY_KV);
    await conn.run(`INSERT INTO kv (k, v, updated) VALUES ('privacy:lines-only', '1', 0)`); // the v1 flag
    await db.purgePrivateData(conn);
    expect(await row('tn:4')).toMatchObject({ owner: null, mail: null });
    expect(await conn.first(`SELECT v FROM kv WHERE k = ?`, db.LINES_ONLY_KV)).toEqual({ v: '1' });
  });

  test('if VACUUM fails the flag is not set, so the purge runs again at the next start-up', async () => {
    const conn = await db.getDb();
    await conn.run(`DELETE FROM kv WHERE k = ?`, db.LINES_ONLY_KV);
    const failing = { ...conn, exec: async (sql: string) => (/VACUUM/i.test(sql) ? Promise.reject(new Error('database is locked')) : conn.exec(sql)) };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await db.purgePrivateData(failing);
    warn.mockRestore();
    expect(await conn.first(`SELECT 1 FROM kv WHERE k = ?`, db.LINES_ONLY_KV)).toBeNull();
    await db.purgePrivateData(conn);
    expect(await conn.first(`SELECT v FROM kv WHERE k = ?`, db.LINES_ONLY_KV)).toEqual({ v: '1' });
  });

  test('PAD-US keeps only the fields the app shows (Loc_Own and the rest are erased)', async () => {
    const conn = await db.getDb();
    const attrs = { Unit_Nm: 'Wharton SF', Loc_Mang: 'NJ DEP', Loc_Own: 'DOE JOHN', Comments: 'x', Own_Type: 'PVT', GAP_Sts: '3', Date_Est: '1955', Loc_Nm: 'y' };
    await insert('padus:9', 'padus', -74.5, 39.8, { kind: 'public', owner: 'New Jersey DEP', attrs });
    await db.purgePrivateData(conn, { force: true });
    expect(JSON.parse((await row('padus:9'))!.attrs)).toEqual({ Unit_Nm: 'Wharton SF', Loc_Mang: 'NJ DEP' });
  });

  test('"public land" from a user-added source (a crafted backup) is cleaned like a private parcel', async () => {
    const conn = await db.getDb();
    await insert('custom-y:1', 'custom-y', -88.8, 35.4, { kind: 'public', owner: 'DOE JOHN', attrs: { OWNER: 'DOE JOHN' } });
    await insert('tn:9', 'tn', -88.8, 35.4, { kind: 'odd', owner: 'DOE JOHN' });
    await db.purgePrivateData(conn, { force: true });
    for (const k of ['custom-y:1', 'tn:9']) {
      expect(await row(k)).toMatchObject({ kind: 'parcel', owner: null, owner2: null, mail: null, unit_name: null, attrs: '{}' });
    }
  });
});

describe('retired sources', () => {
  test("California data saved by an older version is deleted, except parcels in the permission tracker", async () => {
    const conn = await db.getDb();
    for (const k of ['ca:1', 'ca:2']) {
      await conn.run(
        `INSERT INTO features (key, kind, source_id, cls, attrs, geom, minx, miny, maxx, maxy, updated) VALUES (?, 'parcel', 'ca', 'private', '{}', '{}', -121, 39, -120.99, 39.01, 0)`,
        k,
      );
      await conn.run(`INSERT INTO feature_tiles (key, source_id, x, y) VALUES (?, 'ca', 1, 1)`, k);
    }
    await conn.run(`INSERT INTO data_tiles (source_id, x, y, fetched, count) VALUES ('ca', 1, 1, 0, 2)`);
    await conn.run(`INSERT INTO landowner_contacts (feature_key, status, updated) VALUES ('ca:2', 'none', 0)`);
    await db.purgePrivateData(conn, { force: true });
    expect(await conn.first(`SELECT 1 FROM features WHERE key = 'ca:1'`)).toBeFalsy();
    expect(await conn.first(`SELECT 1 FROM features WHERE key = 'ca:2'`)).toBeTruthy();
    expect(await conn.first(`SELECT 1 FROM data_tiles WHERE source_id = 'ca'`)).toBeFalsy();
    expect(await conn.first(`SELECT 1 FROM feature_tiles WHERE source_id = 'ca'`)).toBeFalsy();
  });
});

describe('copiedFromData', () => {
  test.each([
    ['DOE JOHN', 'DOE JOHN', null, true],
    ['John Doe', 'DOE JOHN', null, true],
    ['Mary', 'DOE JOHN', 'C/O MARY', true],
    ['Bob next door', 'DOE JOHN', null, false],
    ['', 'DOE JOHN', null, false],
    ['DOE', null, null, false],
  ])('%p vs %p / %p → %p', (name, owner, owner2, out) => expect(db.copiedFromData(name, owner, owner2)).toBe(out));
});
