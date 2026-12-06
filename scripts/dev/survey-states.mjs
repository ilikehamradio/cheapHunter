#!/usr/bin/env node
/**
 * Surveys every US state (+DC) for a free, public, statewide parcel layer with
 * owner names, using the ArcGIS Online catalog.
 *
 *   node scripts/dev/survey-states.mjs [ST ...] > survey.json
 *
 * For each candidate layer it checks: polygon geometry, an owner-name field,
 * extent (statewide vs one county), whether 5 probe points across the state
 * return parcels, and whether sample owners are actually filled in.
 * Results are printed as JSON lines on stdout; progress goes to stderr.
 */

export const STATES = {
  AL: ['Alabama', [-88.47, 30.22, -84.89, 35.01]], AK: ['Alaska', [-179.15, 51.21, -129.98, 71.39]],
  AZ: ['Arizona', [-114.82, 31.33, -109.04, 37.0]], AR: ['Arkansas', [-94.62, 33.0, -89.64, 36.5]],
  CA: ['California', [-124.41, 32.53, -114.13, 42.01]], CO: ['Colorado', [-109.06, 36.99, -102.04, 41.0]],
  CT: ['Connecticut', [-73.73, 40.98, -71.79, 42.05]], DE: ['Delaware', [-75.79, 38.45, -75.05, 39.84]],
  DC: ['District of Columbia', [-77.12, 38.79, -76.91, 38.99]], FL: ['Florida', [-87.63, 24.52, -80.03, 31.0]],
  GA: ['Georgia', [-85.61, 30.36, -80.84, 35.0]], HI: ['Hawaii', [-160.25, 18.91, -154.81, 22.24]],
  ID: ['Idaho', [-117.24, 41.99, -111.04, 49.0]], IL: ['Illinois', [-91.51, 36.97, -87.02, 42.51]],
  IN: ['Indiana', [-88.1, 37.77, -84.78, 41.76]], IA: ['Iowa', [-96.64, 40.38, -90.14, 43.5]],
  KS: ['Kansas', [-102.05, 36.99, -94.59, 40.0]], KY: ['Kentucky', [-89.57, 36.5, -81.96, 39.15]],
  LA: ['Louisiana', [-94.04, 28.93, -88.82, 33.02]], ME: ['Maine', [-71.08, 43.06, -66.95, 47.46]],
  MD: ['Maryland', [-79.49, 37.91, -75.05, 39.72]], MA: ['Massachusetts', [-73.51, 41.24, -69.93, 42.89]],
  MI: ['Michigan', [-90.42, 41.7, -82.41, 48.31]], MN: ['Minnesota', [-97.24, 43.5, -89.49, 49.38]],
  MS: ['Mississippi', [-91.66, 30.17, -88.1, 35.0]], MO: ['Missouri', [-95.77, 35.99, -89.1, 40.61]],
  MT: ['Montana', [-116.05, 44.36, -104.04, 49.0]], NE: ['Nebraska', [-104.05, 40.0, -95.31, 43.0]],
  NV: ['Nevada', [-120.01, 35.0, -114.04, 42.0]], NH: ['New Hampshire', [-72.56, 42.7, -70.7, 45.31]],
  NJ: ['New Jersey', [-75.56, 38.93, -73.89, 41.36]], NM: ['New Mexico', [-109.05, 31.33, -103.0, 37.0]],
  NY: ['New York', [-79.76, 40.5, -71.86, 45.02]], NC: ['North Carolina', [-84.32, 33.84, -75.46, 36.59]],
  ND: ['North Dakota', [-104.05, 45.94, -96.55, 49.0]], OH: ['Ohio', [-84.82, 38.4, -80.52, 41.98]],
  OK: ['Oklahoma', [-103.0, 33.62, -94.43, 37.0]], OR: ['Oregon', [-124.57, 41.99, -116.46, 46.29]],
  PA: ['Pennsylvania', [-80.52, 39.72, -74.69, 42.27]], RI: ['Rhode Island', [-71.86, 41.15, -71.12, 42.02]],
  SC: ['South Carolina', [-83.35, 32.03, -78.54, 35.22]], SD: ['South Dakota', [-104.06, 42.48, -96.44, 45.95]],
  TN: ['Tennessee', [-90.31, 34.98, -81.65, 36.68]], TX: ['Texas', [-106.65, 25.84, -93.51, 36.5]],
  UT: ['Utah', [-114.05, 37.0, -109.04, 42.0]], VT: ['Vermont', [-73.44, 42.73, -71.46, 45.02]],
  VA: ['Virginia', [-83.68, 36.54, -75.24, 39.47]], WA: ['Washington', [-124.73, 45.54, -116.92, 49.0]],
  WV: ['West Virginia', [-82.64, 37.2, -77.72, 40.64]], WI: ['Wisconsin', [-92.89, 42.49, -86.25, 47.31]],
  WY: ['Wyoming', [-111.06, 40.99, -104.05, 45.01]],
};

const UA = { 'User-Agent': 'CheapHunter/1.0 (state parcel coverage survey)' };
const OWNER_RE = /^(own(er)?(_?n(a)?me?)?1?|owner_?name|ownname|ownernme1|owner1|own_name|ownername|taxpayer(_?name)?|name1|deeded_?owner|grantee)$/i;

async function getJson(url, ms = 20000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { headers: UA, signal: ctrl.signal });
    if (!r.ok) return { error: { message: `HTTP ${r.status}` } };
    return await r.json();
  } catch (e) {
    return { error: { message: String(e?.message ?? e) } };
  } finally {
    clearTimeout(t);
  }
}

const qs = (o) => Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');

function toLonLat(ext) {
  const wkid = ext?.spatialReference?.latestWkid ?? ext?.spatialReference?.wkid;
  if (wkid === 4326 || wkid === 4269) return [ext.xmin, ext.ymin, ext.xmax, ext.ymax];
  if (wkid === 3857 || wkid === 102100) {
    const lon = (x) => (x / 6378137) * (180 / Math.PI);
    const lat = (y) => (Math.atan(Math.exp(y / 6378137)) * 2 - Math.PI / 2) * (180 / Math.PI);
    return [lon(ext.xmin), lat(ext.ymin), lon(ext.xmax), lat(ext.ymax)];
  }
  return null; // state plane etc. — decided by probing instead
}

const area = (b) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
const overlap = (a, b) => area([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]);

async function search(q) {
  const j = await getJson(`https://www.arcgis.com/sharing/rest/search?${qs({ q, f: 'json', num: 25, sortField: 'numviews', sortOrder: 'desc' })}`);
  return (j.results ?? []).filter((r) => r.url && /(Feature|Map) Service/.test(r.type));
}

/** Expand a service URL to its polygon layers. */
async function layersOf(url) {
  const base = url.replace(/\/+$/, '');
  if (/\/(FeatureServer|MapServer)\/\d+$/.test(base)) return [base];
  const j = await getJson(`${base}?f=json`);
  return (j.layers ?? []).filter((l) => !l.subLayerIds && (!l.geometryType || l.geometryType === 'esriGeometryPolygon')).slice(0, 6).map((l) => `${base}/${l.id}`);
}

function probePoints(b) {
  return [[0.5, 0.5], [0.3, 0.3], [0.7, 0.7], [0.3, 0.7], [0.7, 0.3]].map(([fx, fy]) => [b[0] + (b[2] - b[0]) * fx, b[1] + (b[3] - b[1]) * fy]);
}

async function evaluate(layerUrl, st, sb) {
  const info = await getJson(`${layerUrl}?f=json`);
  if (info.error || info.geometryType !== 'esriGeometryPolygon') return null;
  const fields = (info.fields ?? []).map((f) => f.name);
  const owner = fields.find((f) => OWNER_RE.test(f));
  const ext = toLonLat(info.extent);
  const extentShare = ext ? overlap(ext, sb) / area(sb) : null;
  if (extentShare !== null && extentShare < 0.3) return { layerUrl, name: info.name, owner, extentShare, statewide: false, skipped: 'small extent' };
  const queryable = /query/i.test(info.capabilities ?? '');
  let hits = 0;
  if (queryable) {
    for (const [x, y] of probePoints(sb)) {
      const c = await getJson(`${layerUrl}/query?${qs({ where: '1=1', geometry: `${x - 0.02},${y - 0.02},${x + 0.02},${y + 0.02}`, geometryType: 'esriGeometryEnvelope', inSR: 4326, spatialRel: 'esriSpatialRelIntersects', returnCountOnly: true, f: 'json' })}`);
      if ((c.count ?? 0) > 0) hits++;
    }
  }
  let ownerFill = null;
  let sample = null;
  if (owner && queryable && hits > 0) {
    const [x, y] = probePoints(sb)[0];
    const s = await getJson(`${layerUrl}/query?${qs({ where: '1=1', outFields: owner, returnGeometry: false, resultRecordCount: 20, f: 'json', geometry: `${x - 0.3},${y - 0.3},${x + 0.3},${y + 0.3}`, geometryType: 'esriGeometryEnvelope', inSR: 4326 })}`);
    const vals = (s.features ?? []).map((f) => String(f.attributes?.[owner] ?? '').trim()).filter((v) => v && v.toLowerCase() !== 'null');
    ownerFill = s.features?.length ? vals.length / s.features.length : null;
    sample = vals[0] ?? null;
  }
  return {
    layerUrl, name: info.name, owner: owner ?? null, fields: fields.length, extentShare, queryable,
    geojson: /geojson/i.test(info.supportedQueryFormats ?? ''), paging: !!info.advancedQueryCapabilities?.supportsPagination,
    hits, ownerFill, sample, statewide: hits >= 4,
  };
}

async function surveyState(st) {
  const [name, sb] = STATES[st];
  const seen = new Set();
  const items = [];
  for (const q of [`"${name}" statewide parcels`, `${name} parcels owner`, `${name} tax parcels`]) {
    for (const r of await search(q)) {
      if (seen.has(r.url) || !/parcel|cadast|propert|tax/i.test(`${r.title} ${r.url}`)) continue;
      seen.add(r.url);
      items.push(r);
    }
  }
  const results = [];
  for (const it of items.slice(0, 12)) {
    for (const layerUrl of await layersOf(it.url)) {
      const ev = await evaluate(layerUrl, st, sb);
      if (ev) results.push({ title: it.title, owner_org: it.owner, ...ev });
    }
  }
  const good = results
    .filter((r) => r.statewide)
    .sort((a, b) => (b.owner ? 1 : 0) - (a.owner ? 1 : 0) || (b.ownerFill ?? 0) - (a.ownerFill ?? 0) || b.hits - a.hits);
  const best = good.find((r) => r.owner && (r.ownerFill ?? 0) > 0.5) ?? good[0] ?? null;
  return { st, name, candidates: results.length, best, statewideLayers: good.slice(0, 4) };
}

const wanted = process.argv.slice(2).map((s) => s.toUpperCase());
const states = wanted.length ? wanted : Object.keys(STATES);
let i = 0;
const out = [];
async function worker() {
  while (i < states.length) {
    const st = states[i++];
    const r = await surveyState(st);
    process.stderr.write(`${st} ${r.best ? `${r.best.owner && r.best.ownerFill > 0.5 ? 'OWNER' : 'no-owner'} ${r.best.hits}/5 ${r.best.layerUrl}` : '— none'}\n`);
    out.push(r);
    console.log(JSON.stringify(r));
  }
}
await Promise.all(Array.from({ length: 6 }, worker));
