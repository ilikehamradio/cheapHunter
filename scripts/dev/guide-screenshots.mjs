#!/usr/bin/env node
/**
 * Re-take the user guide screenshots (docs/images/*.webp, used by docs/user-guide.md) from made-up demo data.
 *
 *   npm run build:web && node scripts/dev/guide-screenshots.mjs [OUT_DIR]      (default: docs/images)
 *
 * Optional forecast shots: CHFORECAST=/path/to/CheapHunterForecast (a checkout with its .venv) also starts that
 * repo's made-up demo server (tools/demo_db.py --fake, on 127.0.0.1 only) and pairs the app with it.
 * SHOTS_ONLY=map,spots,... runs only some groups (the groups are listed below). The storage group (Photos & storage) stands in
 * made-up storage answers and a made-up live copy (the demo server has no drive or copies to show). The camlink group
 * (link a spot to a forecast camera) gives two demo cameras made-up locations on the checked public land, in the
 * browser only (CAMERA_PLACES). The upload group sends three made-up plain-color photos to the throwaway demo server.
 * Groups: start, map, land, search, spots, nav, wind, offline, settings, forecast, storage, season, gallery, fixanimal,
 * upload, sharein, serversettings, camlink, facing, stack, select, howto, gps.
 * The demo server shows its real demo photos (tools/screenshots/demo-photos there: trail-cam photos by the project
 * author, CC BY 4.0; the guides say so). SHOTS_PHOTOS=0 gives plain colors instead.
 * SHOTS_LOCAL=1 reaches nothing but this computer (127.0.0.1): no map tiles, land data, weather or place search.
 * Only for the groups whose pictures show no map (LOCAL_GROUPS: settings, forecast, storage, season, gallery,
 * fixanimal, upload, sharein, serversettings, howto), so SHOTS_ONLY must name some of those and no others.
 * No picture shows a folder of this computer: the demo server's throwaway folders read as /photos and /data
 * (guideShotPaths.mjs), and a shot that still shows the work, temporary or home folder stops the run.
 *
 * Works like scripts/dev/screenshots.mjs (the README shots):
 * - Serves dist/ with `vite preview` on 127.0.0.1 and drives a headless Chromium with a fresh, throwaway profile at
 *   a phone-sized viewport. Nothing is signed in to and nothing personal is sent.
 * - Demo spots, a track and a hunt area are loaded through the app's own "Restore from a backup", from a backup
 *   built in memory. All of it is made up.
 * - Map location: deep inside Catoosa Wildlife Management Area (Cumberland County, Tennessee), state land owned
 *   and managed by the Tennessee Wildlife Resources Agency and open to hunting. Every demo point, and the whole
 *   visible map at the zooms used (14 and closer), lies inside VERIFIED_BBOX. That box was checked against the
 *   app's own sources: PAD-US 4.1 (one unit only: "Catoosa Wildlife Management Area", state fish and wildlife,
 *   covering the whole box), the TWRA WMA layer (only "Catoosa WMA - Crooked Fork") and the Tennessee property
 *   boundaries layer (exactly one tax parcel, the large tract that spans the WMA). No private parcel is in view.
 *   The app shows no owner for any parcel; the official-record button is shown but never pressed.
 * - Forecast screens use the forecast server's own made-up demo (Gila Wilderness, New Mexico). The demo server
 *   is reached as the example home address http://192.168.50.50 (and, for the strong http warning only,
 *   http://forecast.example.com): the browser answers those addresses itself from the local demo server. Nothing
 *   is ever sent to them: every request passes the route in main(), which answers the http ones from 127.0.0.1
 *   and stops the https ones (and with SHOTS_LOCAL=1 the browser has a dead proxy for all but 127.0.0.1 besides).
 *   For the shots that need the Android app's look with photos (the Season log's ranges, Wrong animal?), the
 *   app is paired for a while with its own address, the way a server that serves the web app itself is: the browser
 *   answers that address's /api/ and /web/api/ from the local demo server too, so the cards show their photos as
 *   they do in the Android app. SHOTS_EXTRA=1 also takes forecast-season-recent-web (the web build's text cards),
 *   forecast-fix-animal-more (More animals open), and forecast-camera and forecast-dark for the server's guides.
 * - Map tiles, land data, elevation and weather come from the same public government services the app uses;
 *   requests to any other host are blocked. The weather service's "nearest town" is dropped from its answer (the
 *   Weather screen shows the coordinates instead) and its wind is a made-up 6 mph from the southwest, so the
 *   scent cone always shows. One place search goes to OpenStreetMap Nominatim, as the app does when asked.
 *
 * Needs Node.js, npm and ImageMagick 7 (`magick`). Playwright and its headless Chromium are installed on first
 * run into ~/.cache/cheaphunter-screenshots (override with SHOTS_TOOLS=/some/dir), never into this repo.
 * Other settings: SHOTS_PORT (default 4175), SHOTS_FORECAST_PORT (8775), SHOTS_WIDTH (720), SHOTS_QUALITY (70),
 * SHOTS_VIEW (the phone's size in CSS px, default 360x800; e.g. 320x640 to check a small phone, not for the guide).
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strToU8, zipSync } from 'fflate';
import { nextPrefs } from './guideShotPrefs.mjs';
import { leakedPath, shownPaths } from './guideShotPaths.mjs';
import { PAIR } from './guideShotSelectors.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = resolve(process.argv[2] ?? join(ROOT, 'docs/images'));
const TOOLS = process.env.SHOTS_TOOLS ?? join(homedir(), '.cache/cheaphunter-screenshots');
const PORT = Number(process.env.SHOTS_PORT ?? 4175);
const APP = `http://127.0.0.1:${PORT}`;
const FC_PORT = Number(process.env.SHOTS_FORECAST_PORT ?? 8775);
const FC_LOCAL = `http://127.0.0.1:${FC_PORT}`;
const FC_HOME = 'http://192.168.50.50'; // example home-network address, answered from FC_LOCAL
/**
 * Nothing in this script may ever send a packet to a home network. Three things keep it so:
 *  1. the example home address is answered by the browser driver (ctx.route below), which also blocks every host
 *     the script doesn't name;
 *  2. tests/lib/noHomeNetworkAddress.test.ts fails if 192.168.1.x is written in any script, test or source file,
 *     in any spelling;
 *  3. this rule, a second lock for requests the routes might miss (a service worker's, a socket): the browser
 *     sends private IPv4 addresses (10.x, 172.16-31.x, 192.168.x, in dotted, decimal, hex or short spellings) to a
 *     proxy that doesn't exist, so they fail on this machine at once. Loopback (the app and the demo server) stays
 *     direct.
 * What the rule does NOT cover (checked in review): link-local addresses (169.254.x), IPv6 forms of a private
 * address ([::ffff:192.168.50.50], [fd00::1]) and names that resolve to one (router.lan). Those rely on 1 and 2
 * alone, so never add such an address or name to this script.
 */
const NO_PRIVATE_TRAFFIC = `function FindProxyForURL(url, host) {
  if (isInNet(host, '127.0.0.0', '255.0.0.0') || host === 'localhost') return 'DIRECT';
  if (isInNet(host, '10.0.0.0', '255.0.0.0') || isInNet(host, '172.16.0.0', '255.240.0.0') || isInNet(host, '192.168.0.0', '255.255.0.0') || isInNet(host, '169.254.0.0', '255.255.0.0')) return 'PROXY 127.0.0.1:9';
  return 'DIRECT';
}`;
const FC_PUBLIC = 'http://forecast.example.com'; // example internet address, only for the strong warning
const FC_TOKEN = 'demo-admin-token-not-a-real-secret';
const WIDTH = Number(process.env.SHOTS_WIDTH ?? 720);
const QUALITY = Number(process.env.SHOTS_QUALITY ?? 70);
const ONLY = process.env.SHOTS_ONLY ? new Set(process.env.SHOTS_ONLY.split(',')) : null;
/** The groups whose pictures show no map: the only ones SHOTS_LOCAL=1 may take. */
const LOCAL_GROUPS = new Set(['settings', 'forecast', 'storage', 'season', 'gallery', 'fixanimal', 'upload', 'sharein', 'serversettings', 'howto']);
const LOCAL = !!process.env.SHOTS_LOCAL;
/** The Forecast screen's first heading: "When deer are moving" (an older server: "Best sits"). */
const FORECAST_UP = /^(Best sits|When .+ (is|are) moving)/i;
const ZONE = 'America/Chicago'; // the map location's time zone

/** Phone viewport (CSS px) and the status bar / gesture bar insets. */
const VIEW = (([w, h]) => ({ width: w || 360, height: h || 800 }))((process.env.SHOTS_VIEW ?? '').split('x').map(Number));
const INSETS = { top: 26, bottom: 16 };

// ---------------------------------------------------------------------------------------------- demo data
/** Checked public land: [west, south, east, north]. Every demo point and the visible map must stay inside. */
const VERIFIED_BBOX = [-84.8745, 36.0623, -84.8535, 36.0977];
/** Map view for the map shots (zoom 14: about 1.4 km across). */
const CENTER = { lat: 36.08, lon: -84.864, zoom: 14 };
/** Where "you" are: the blue dot, by the truck. */
const GPS = { lat: 36.0748, lon: -84.8663 };

const DAY = 86400e3;
const T0 = Date.UTC(2026, 10, 8, 14, 0); // made-up dates in November 2026
const SPOTS = [
  { id: 'demo-parking', name: 'Truck parking', icon: 'parking', lat: 36.07455, lon: -84.86655, at: 0 },
  { id: 'demo-stand', name: 'Ridge stand', icon: 'stand', lat: 36.08135, lon: -84.86225, at: 1, facing: 300,
    notes: 'Works on a S or SW wind. Walk in along the creek, then up the spur.' },
  { id: 'demo-camera', name: 'Creek camera', icon: 'camera', lat: 36.0791, lon: -84.8676, at: 2, facing: 135, fov: 50,
    notes: 'Faces the crossing. Example data.' },
  { id: 'demo-crossing', name: 'Creek crossing', icon: 'fence', lat: 36.07865, lon: -84.86705, at: 2,
    notes: 'Shallow, rocky bottom. Easy to cross quietly.' },
  // a second camera a few meters from the crossing: the two markers stack into one "2 spots" badge
  { id: 'demo-camera-2', name: 'Crossing camera', icon: 'camera', lat: 36.07871, lon: -84.86711, at: 3, facing: 20, fov: 50 },
  { id: 'demo-blind', name: 'Saddle blind', icon: 'blind', lat: 36.0861, lon: -84.8672, at: 2 },
  { id: 'demo-scrape', name: 'Scrape line', icon: 'scrape', lat: 36.07745, lon: -84.8634, at: 3 },
  { id: 'demo-bedding', name: 'North-face bedding', icon: 'bedding', lat: 36.0872, lon: -84.8647, at: 4 },
  { id: 'demo-rub', name: 'Rub cluster', icon: 'rub', lat: 36.0832, lon: -84.86685, at: 5 },
  { id: 'demo-sighting', name: 'Gobbler sighting', icon: 'sighting', lat: 36.0889, lon: -84.8612, at: 6,
    game: 'turkey', game_subtype: 'gobbler', notes: 'Three birds strutting on the bench at first light.' },
  { id: 'demo-harvest', name: 'Ridge buck', icon: 'harvest', lat: 36.0829, lon: -84.8645, at: 7,
    game: 'deer', game_subtype: 'buck', weapon: 'bow', antler_points: 8, weight: 165, weight_unit: 'lb',
    taken_at: Date.UTC(2026, 10, 15, 12, 40), notes: 'Came in on the scrape line, 20 yards. Example data.' },
];
const ICON_COLORS = { camera: '#37474f', parking: '#455a64', stand: '#8d5524', fence: '#9e9e9e', blind: '#556b2f', scrape: '#a0522d', bedding: '#7cb342', rub: '#6d4c41', sighting: '#1e88e5', harvest: '#d32f2f' };
const TRACK = [
  [36.0748, -84.8663], [36.07455, -84.86655], [36.0761, -84.8669], [36.07865, -84.86705], [36.0797, -84.8655],
  [36.0806, -84.8641], [36.0811, -84.8630], [36.08135, -84.86225],
];
const AREA = [[-84.8622, 36.0852], [-84.8590, 36.0860], [-84.8584, 36.0832], [-84.8611, 36.0824]];
/**
 * Made-up locations for two of the demo server's cameras (its demo cameras have none), on the checked public land:
 * "creek" about 20 m from the Creek camera spot (a link suggestion, and a place that differs from the spot's), and
 * "meadow" away from every spot ("Forecast cameras without a spot"). Added to the demo server's camera list in the
 * browser only.
 */
const CAMERA_PLACES = { creek: [36.07925, -84.86745], meadow: [36.0905, -84.859] };
/** Measure: points tapped on screen (CSS px), on empty map left of the spots. */
const MEASURE_TAPS = [[45, 190], [90, 300], [55, 420], [95, 520]];
/** Tap here (CSS px) for a land card: empty map, no marker. */
const LAND_TAP = [70, 230];
/** The one tax parcel in view (the large tract the WMA is on); searched by its ID. */
const STATE_PARCEL_ID = '018 004    00100 000 2026';

function haversine([la1, lo1], [la2, lo2]) {
  const r = Math.PI / 180;
  const a = Math.sin(((la2 - la1) * r) / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(((lo2 - lo1) * r) / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(a));
}

function checkInside() {
  const [w, s, e, n] = VERIFIED_BBOX;
  // the visible map at CENTER (zoom 14, 512 px tiles), with margin
  const degPerPx = 360 / (512 * 2 ** CENTER.zoom);
  const half = [(VIEW.width / 2) * degPerPx * 1.2, (VIEW.height / 2) * degPerPx * Math.cos((CENTER.lat * Math.PI) / 180) * 1.2];
  const pts = [
    ...SPOTS.map((p) => [p.lat, p.lon]), ...Object.values(CAMERA_PLACES), ...TRACK, ...AREA.map(([lo, la]) => [la, lo]), [GPS.lat, GPS.lon],
    [CENTER.lat - half[1], CENTER.lon - half[0]], [CENTER.lat + half[1], CENTER.lon + half[0]],
  ];
  for (const [la, lo] of pts) {
    if (!(lo > w && lo < e && la > s && la < n)) throw new Error(`demo point ${la}, ${lo} is outside the checked public land`);
  }
}

/** A Cheap Hunter backup (.zip) with the demo spots, track and hunt area (see src/lib/backup.ts). */
function demoBackup() {
  const waypoints = SPOTS.map((p) => ({
    id: p.id, name: p.name, icon: p.icon, color: ICON_COLORS[p.icon], lat: p.lat, lon: p.lon,
    notes: p.notes ?? null, photo: null, photos: '[]', created: T0 + p.at * DAY, game: p.game ?? null, game_subtype: p.game_subtype ?? null,
    game_other: null, weapon: p.weapon ?? null, weapon_other: null, antler_points: p.antler_points ?? null, weight: p.weight ?? null,
    weight_unit: p.weight_unit ?? null, taken_at: p.taken_at ?? null, facing: p.facing ?? null, fov: p.fov ?? null,
    server_camera: null, server_id: null,
  }));
  const started = T0 + 6 * DAY + 3600e3;
  let distance = 0;
  for (let i = 1; i < TRACK.length; i++) distance += haversine(TRACK[i - 1], TRACK[i]);
  const track_points = TRACK.map(([lat, lon], i) => ({ track_id: 'demo-track', t: started + i * 90e3, lat, lon, alt: null, acc: 5 }));
  const backup = {
    format: 'cheap-hunter-backup',
    version: 1,
    created: T0 + 8 * DAY,
    tables: {
      waypoints,
      tracks: [{ id: 'demo-track', name: 'Walk in to the ridge stand', color: '#ff3b30', started, ended: started + TRACK.length * 90e3, distance, visible: 1 }],
      track_points,
      shapes: [{ id: 'demo-area', name: 'Bench hunt area', type: 'polygon', color: '#ffb300', coords: JSON.stringify(AREA), notes: null, created: T0 }],
    },
  };
  return zipSync({ 'cheap-hunter-backup.json': strToU8(JSON.stringify(backup)) });
}

// ---------------------------------------------------------------------------------------------- tools
function playwright() {
  if (!existsSync(join(TOOLS, 'node_modules/playwright'))) {
    console.log(`==> Installing Playwright into ${TOOLS} (once)`);
    mkdirSync(TOOLS, { recursive: true });
    execFileSync('npm', ['init', '-y'], { cwd: TOOLS, stdio: 'ignore' });
    execFileSync('npm', ['install', '--silent', 'playwright'], { cwd: TOOLS, stdio: 'inherit' });
  }
  process.env.PLAYWRIGHT_BROWSERS_PATH ??= join(TOOLS, 'browsers');
  if (!process.env.SHOTS_CHROMIUM) execFileSync('npx', ['playwright', 'install', 'chromium-headless-shell'], { cwd: TOOLS, stdio: 'ignore' });
  return createRequire(join(TOOLS, 'package.json'))('playwright');
}

/** Hosts the app needs for these screens. Everything else is blocked. */
const ALLOWED_HOSTS = new Set([
  '127.0.0.1', 'basemap.nationalmap.gov', 'elevation.nationalmap.gov', 'api.weather.gov',
  'services.arcgis.com', // PAD-US
  'services1.arcgis.com', // Tennessee property boundaries
  'services3.arcgis.com', // TWRA wildlife management areas
  'nominatim.openstreetmap.org', // one place search
]);

/** Status bar (time, Wi-Fi, battery) and gesture bar drawn over the safe-area insets, like a phone. */
const PHONE_CHROME = `(() => {
  const css = \`
    #shot-status { position: fixed; top: 0; left: 0; right: 0; height: ${INSETS.top}px; z-index: 2147483647; pointer-events: none;
      display: flex; align-items: center; justify-content: space-between; padding: 0 16px;
      font: 500 13px Roboto, 'Noto Sans', sans-serif; color: #1b1b1b; }
    #shot-status svg { fill: currentColor; height: 13px; margin-left: 4px; }
    #shot-gesture { position: fixed; bottom: 6px; left: 50%; width: 108px; margin-left: -54px; height: 4px; border-radius: 2px;
      background: #1b1b1b; opacity: .75; z-index: 2147483647; pointer-events: none; }
    html.ion-palette-dark #shot-status, html.dark #shot-status { color: #f2f2f2; }
    html.ion-palette-dark #shot-gesture, html.dark #shot-gesture { background: #f2f2f2; }
    @media (prefers-color-scheme: dark) { #shot-status { color: #f2f2f2; } #shot-gesture { background: #f2f2f2; } }\`;
  const add = () => {
    if (document.getElementById('shot-status')) return;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    const bar = document.createElement('div'); bar.id = 'shot-status';
    bar.innerHTML = '<span>7:30</span><span>' +
      '<svg viewBox="0 0 24 24"><path d="M12 21 23.6 7A17 17 0 0 0 .4 7z"/></svg>' +
      '<svg viewBox="0 0 26 13"><rect x="0" y="0" width="22" height="13" rx="3"/><rect x="23" y="4" width="2.5" height="5" rx="1"/></svg></span>';
    document.body.appendChild(bar);
    const g = document.createElement('div'); g.id = 'shot-gesture'; document.body.appendChild(g);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add); else add();
})();`;


// ---------------------------------------------------------------------------------------------- made-up storage status
/** Check for new versions: a made-up newer release in the server's status (forecast-update-check), answered in the browser. */
const MOCK_UPDATE = {
  version: '0.1.29', update_check: true, update_available: true, latest_version: '0.1.30', checked_at: '2026-11-20T06:00:00',
  release_url: 'https://github.com/ilikehamradio/CheapHunterForecast/releases/tag/v0.1.30',
};
/** Checking photos again after a better animal model (forecast-recheck): a made-up run half way, answered in the browser. */
const MOCK_RECHECK = {
  job: { id: 1, job: 'recheck:1', embed: true, phase: 'below', below: 0.6, done: 1240, total: 3100, photos_total: 980, changed: 212,
    photos: 0, failed: 0, reason: 'model', started_at: '2026-11-20T14:00:00', paused: false, minutes_left: 8 },
  notice: { from: 'bioclip', to: 'bioclip2', name: 'BioCLIP 2', from_name: 'BioCLIP', at: '2026-11-20T14:00:00' },
  below: 0.6, model: { id: 'bioclip2', name: 'BioCLIP 2' }, learns: true, runs: [],
};
// For the Photos & storage shots (the demo server has no drive or copies to show), made-up answers to /api/v1/admin/storage and
// /api/v1/admin/imports from here, and a made-up live event stream inside the page.
const MOCK_STORAGE = {
  hardware: { model: 'Raspberry Pi 5 Model B', is_pi: true },
  drive: { present: true, label: 'TRAILCAMS', fs: 'exfat', total_bytes: 1_000_204_886_016, free_bytes: 712_480_000_000, low_space: false },
  sftp: { enabled: true, port: 2222, user: 'photos', fingerprint: 'SHA256:dEmO0nLy7xQ2mK9pV4sW1bN8cR5tY3uZ6aE0fG2hJ4k' },
  auto_import: { enabled: true, supported: true, reason: null },
};
const MOCK_IMPORT = {
  id: 'demo-import-2', source: 'sd', card_label: 'CAM1', camera: 'Water hole', state: 'copying', files_total: 312, files_done: 127, files_skipped: 4,
  bytes_total: 3_410_000_000, bytes_done: 1_432_000_000, rate_bps: 21_400_000, eta_s: 95, started_at: '2026-11-20T15:02:00Z', finished_at: null,
  error: null, safe_to_remove: false,
};
const MOCK_RECENT = [
  { ...MOCK_IMPORT, id: 'demo-import-1', card_label: 'CAM2', camera: 'Trail', state: 'done', files_total: 208, files_done: 208, files_skipped: 0,
    bytes_total: 2_150_000_000, bytes_done: 2_150_000_000, rate_bps: null, eta_s: null, started_at: '2026-11-18T13:40:00Z',
    finished_at: '2026-11-18T13:44:00Z', safe_to_remove: true },
  { ...MOCK_IMPORT, id: 'demo-import-0', source: 'sftp', card_label: null, camera: null, state: 'done', files_total: 36, files_done: 36,
    files_skipped: 0, bytes_total: 410_000_000, bytes_done: 410_000_000, rate_bps: null, eta_s: null, started_at: '2026-11-15T18:05:00Z',
    finished_at: '2026-11-15T18:06:00Z', safe_to_remove: true },
];
/** The server's event stream, in the page (a fetch() that stays open, with a ping every 15 s). */
const MOCK_IMPORT_STREAM = `(() => {
  const real = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    if (url.pathname !== '/api/v1/admin/imports/events') return real(input, init);
    const enc = new TextEncoder();
    const body = new ReadableStream({
      start(c) {
        // the made-up copy runs only for the Photos & storage shots (the script sets shots-importing for them)
        if (localStorage.getItem('shots-importing')) c.enqueue(enc.encode('event: import\\ndata: ' + ${JSON.stringify(JSON.stringify(MOCK_IMPORT))} + '\\n\\n'));
        const t = setInterval(() => c.enqueue(enc.encode('event: ping\\ndata: {}\\n\\n')), 15000);
        init?.signal?.addEventListener('abort', () => { clearInterval(t); try { c.error(new DOMException('aborted', 'AbortError')); } catch {} });
      },
    });
    return Promise.resolve(new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));
  };
})();`;
// ---------------------------------------------------------------------------------------------- forecast demo server
async function startForecast(work) {
  const repo = process.env.CHFORECAST;
  if (!repo) return null;
  const py = process.env.PYTHON ?? join(repo, '.venv/bin/python');
  const data = join(work, 'fc-drive', 'CheapHunter');
  console.log(`==> Forecast demo server from ${repo} on ${FC_LOCAL}`);
  if (await fetch(`${FC_LOCAL}/api/v1/health`).then(() => true, () => false)) throw new Error(`something already answers on ${FC_LOCAL}: stop it first`);
  execFileSync(py, [join(repo, 'tools/demo_db.py'), data, '--fake', ...(process.env.SHOTS_PHOTOS !== '0' ? ['--photos', join(repo, 'tools/screenshots/demo-photos')] : []), '--lat', '33.30', '--lon', '-108.45', '--tz', 'America/Denver'], { stdio: 'ignore' });
  const env = {
    ...process.env, PYTHONPATH: join(repo, 'src'), DATA_DIR: data, MODELS_DIR: join(work, 'fc-models'),
    PHOTO_SOURCE: `local:${join(data, 'photos')}`,
    // the server's "drive" is the folder holding the data folder (named CheapHunter), so the demo photos are the
    // server's own photo library and Upload photos can save there
    CHF_DRIVE_DIR: dirname(data), WEATHER_ENABLED: 'false', LAT: '33.30', LON: '-108.45', TZ: 'America/Denver',
    PUBLIC_URL: 'https://forecast.example.com', API_TOKEN: FC_TOKEN, HOME: work, RCLONE_CONFIG: join(work, 'none.conf'),
    ALLOWED_ORIGINS: APP,
  };
  mkdirSync(env.MODELS_DIR, { recursive: true });
  const proc = spawn(py, ['-m', 'chforecast.cli', 'serve', '--host', '127.0.0.1', '--port', String(FC_PORT)], { env, stdio: 'ignore', detached: true });
  for (let i = 0; i < 60; i++) {
    if (await fetch(`${FC_LOCAL}/api/v1/health`).then((r) => r.ok, () => false)) return proc;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('forecast demo server did not start');
}

// ---------------------------------------------------------------------------------------------- shooting
async function main() {
  checkInside();
  if (LOCAL && (!ONLY || [...ONLY].some((g) => !LOCAL_GROUPS.has(g))))
    throw new Error(`SHOTS_LOCAL=1 takes only groups without a map: set SHOTS_ONLY to some of ${[...LOCAL_GROUPS].join(',')}`);
  if (!existsSync(join(ROOT, 'dist/index.html'))) throw new Error('no dist/: run npm run build:web first');
  execFileSync('magick', ['-version'], { stdio: 'ignore' });
  const { chromium } = playwright();

  const work = mkdtempSync(join(tmpdir(), 'ch-guide-shots-'));
  const pngDir = join(work, 'png');
  mkdirSync(pngDir);
  mkdirSync(OUT, { recursive: true });
  const backupFile = join(work, 'demo-backup.zip');
  writeFileSync(backupFile, demoBackup());

  // another run (another checkout's dist/) on the same port would be shot in place of this one: stop before starting
  if (await fetch(APP).then(() => true, () => false)) throw new Error(`something already answers on ${APP}: stop it first, or set SHOTS_PORT`);
  console.log(`==> Serving dist/ on ${APP}`);
  const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
    cwd: ROOT, stdio: 'ignore', detached: true,
  });
  let fcServer = null;
  let ctx;
  const shots = [];
  try {
    for (let i = 0; i < 60; i++) {
      if (await fetch(APP).then((r) => r.ok, () => false)) break;
      await new Promise((r) => setTimeout(r, 500));
    }
    fcServer = await startForecast(work);
    /** The demo server has no drive, SFTP inbox or SD card copy to show: made-up answers stand in for its storage API. */
    const mockStorage = !!fcServer;
    if (mockStorage) console.log("==> Using made-up storage status (drive, SFTP inbox, a live SD card copy)");

    ctx = await chromium.launchPersistentContext(join(work, 'profile'), {
      // SHOTS_LOCAL: under the route below, a dead local proxy (nothing listens on port 9; only 127.0.0.1 goes
      // around it), so a request the route missed fails on this computer and can't leave it
      ...(LOCAL ? { proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' } } : {}),
      headless: true, ...(process.env.SHOTS_CHROMIUM ? { executablePath: process.env.SHOTS_CHROMIUM } : {}), viewport: VIEW, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
      colorScheme: 'light', timezoneId: ZONE, locale: 'en-US', permissions: ['geolocation', 'clipboard-read', 'clipboard-write'],
      // never both: Chromium would follow this rule and ignore the dead proxy above, which stops more
      args: LOCAL ? [] : [`--proxy-pac-url=data:application/x-ns-proxy-autoconfig;base64,${Buffer.from(NO_PRIVATE_TRAFFIC).toString('base64')}`],
    });
    await ctx.addInitScript(PHONE_CHROME);
    if (mockStorage) await ctx.addInitScript(MOCK_IMPORT_STREAM);
    /** Forecast server reachable? (false = "the server is down", for the saved-copy shot) */
    /** update: a made-up newer server version in the status (the demo server's own check stays off; GitHub is never asked) */
    /** sameSite: the app is paired with its own address (the Android app's look with photos), answered from the demo */
    const fc = { up: true, importing: false, update: false, recheck: false, sameSite: false };
    /** No signal for the weather service (false = it answers), for the scent cone's saved-copy shot */
    const wx = { offline: false };
    await ctx.route('**/*', async (route) => {
      const u = new URL(route.request().url());
      if (fc.sameSite && u.origin === APP && /^\/(api|web\/api)\//.test(u.pathname)) {
        if (!fc.up || !fcServer) return route.abort('connectionrefused');
        return route.fulfill({ response: await route.fetch({ url: FC_LOCAL + u.pathname + u.search }) });
      }
      // the example forecast addresses: plain http answered from the local demo server, https never answers
      if (u.hostname === '192.168.50.50' || u.hostname === 'forecast.example.com') {
        if (u.protocol !== 'http:' || !fc.up || !fcServer) return route.abort('connectionrefused');
        if (process.env.SHOTS_DEBUG) console.error('fc', route.request().method(), u.href);
        const mockGet = mockStorage && route.request().method() === 'GET'; // preflights still go to the demo server
        if (mockGet && u.pathname === '/api/v1/admin/storage') return route.fulfill({ json: MOCK_STORAGE, headers: { 'access-control-allow-origin': APP } });
        if (mockGet && u.pathname === '/api/v1/admin/imports')
          return route.fulfill({ json: { active: fc.importing ? MOCK_IMPORT : null, recent: MOCK_RECENT }, headers: { 'access-control-allow-origin': APP } });
        if (u.pathname === '/app-signin') {
          // the server's sign-in answer is a redirect to its Settings with a session cookie: the cookie is set for
          // the example address, and a tiny page in its place goes on to the server's Settings
          const res = await route.fetch({ url: FC_LOCAL + u.pathname, maxRedirects: 0 });
          const sid = /^([^=]+)=([^;]*)/.exec(res.headers()['set-cookie'] ?? '');
          if (process.env.SHOTS_DEBUG) console.error('signin', res.status(), res.headers()['location'], !!sid);
          if (sid) await ctx.addCookies([{ name: sid[1], value: sid[2], url: FC_HOME, httpOnly: true, sameSite: 'Strict' }]);
          return route.fulfill({ status: 200, contentType: 'text/html', body: `<script>location.replace('/#settings')</script>` });
        }
        if (fc.recheck && route.request().method() === 'GET' && u.pathname === '/api/v1/recheck')
          return route.fulfill({ json: MOCK_RECHECK, headers: { 'access-control-allow-origin': APP } });
        const res = await route.fetch({ url: FC_LOCAL + u.pathname + u.search });
        if (fc.update && route.request().method() === 'GET' && u.pathname === '/api/v1/status' && res.ok())
          return route.fulfill({ response: res, json: { ...(await res.json()), ...MOCK_UPDATE }, headers: { ...res.headers(), 'access-control-allow-origin': APP } });
        if (route.request().method() === 'GET' && u.pathname === '/api/v1/properties' && res.ok()) {
          // made-up camera locations on the checked public land, for the spot link shots (admin key only)
          const props = await res.json();
          for (const p of Array.isArray(props) ? props : [])
            // the demo's other cameras are in New Mexico: left without a location, or they'd read "1350 mi from this spot"
            for (const c of p.cameras ?? []) [c.lat, c.lon] = CAMERA_PLACES[c.camera] ?? [null, null];
          return route.fulfill({ response: res, json: props, headers: { ...res.headers(), 'access-control-allow-origin': APP } });
        }
        return route.fulfill({ response: res, headers: { ...res.headers(), 'access-control-allow-origin': APP } });
      }
      if (!ALLOWED_HOSTS.has(u.hostname) || (LOCAL && u.hostname !== '127.0.0.1')) {
        if (process.env.SHOTS_DEBUG) console.error('blocked', u.href);
        return route.abort();
      }
      if (u.hostname === 'api.weather.gov' && wx.offline) return route.abort('internetdisconnected');
      if (u.hostname === 'api.weather.gov' && u.pathname.startsWith('/points/')) {
        const res = await route.fetch();
        const body = await res.json();
        if (body?.properties) delete body.properties.relativeLocation;
        return route.fulfill({ response: res, json: body });
      }
      if (u.hostname === 'api.weather.gov' && u.pathname.includes('/forecast')) {
        const res = await route.fetch();
        const body = await res.json();
        for (const p of body?.properties?.periods ?? []) Object.assign(p, { windSpeed: '6 mph', windDirection: 'SW' });
        return route.fulfill({ response: res, json: body });
      }
      return route.continue();
    });
    const page = ctx.pages()[0] ?? (await ctx.newPage());
    if (process.env.SHOTS_DEBUG) page.on('console', (m) => console.error('console:', m.text().slice(0, 300)));
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: INSETS });

    let inflight = 0;
    page.on('request', () => inflight++);
    page.on('requestfinished', () => inflight--);
    page.on('requestfailed', () => inflight--);
    const settle = async (min = 1500, max = 45000) => {
      const end = Date.now() + max;
      await page.waitForTimeout(min);
      let quiet = 0;
      while (Date.now() < end && quiet < 4) {
        quiet = inflight <= 0 && !(await page.locator('.coord .spin').count()) ? quiet + 1 : 0;
        await page.waitForTimeout(500);
      }
      await page.waitForTimeout(800);
    };
    const shot = async (name, opts = {}) => {
      const pg = opts.page ?? page;
      await pg.waitForTimeout(opts.wait ?? 400);
      // this computer's folders never show: the demo server's read as /photos and /data, anything else stops the run
      const seen = await pg.evaluate((swaps) => {
        const it = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n; (n = it.nextNode());) for (const [real, shown] of swaps) if (n.nodeValue.includes(real)) n.nodeValue = n.nodeValue.split(real).join(shown);
        return document.body.innerText + '\n' + [...document.querySelectorAll('input, textarea')].map((i) => i.value).join('\n');
      }, shownPaths(work));
      const leak = leakedPath(seen, [work, tmpdir(), homedir()]);
      if (leak) throw new Error(`${name}: the page shows a folder of this computer (${leak})`);
      // clip: part of the screen only (CSS px), e.g. the top of the map for the GPS pill
      await pg.screenshot({ path: join(pngDir, `${name}.png`), animations: 'disabled', ...(opts.clip ? { clip: opts.clip } : {}) });
      shots.push(name);
      console.log(`  ${name}`);
    };
    /**
     * Write the settings for the next screen: BASE over the stored ones (it turns the demo spots, tracks and areas back
     * on after a group hid them), then this screen's patch (see guideShotPrefs.mjs).
     */
    const setPrefs = async (patch) => {
      const k = 'CapacitorStorage.cheaphunter-settings';
      const stored = JSON.parse((await page.evaluate((key) => localStorage.getItem(key), k)) || '{}');
      await page.evaluate(([key, v]) => localStorage.setItem(key, v), [k, JSON.stringify(nextPrefs(stored, CENTER, patch))]);
    };
    /** Open the map fresh at CENTER with these settings; the GPS fix only arrives once the map is placed. */
    const openMap = async (patch = {}) => {
      await ctx.setGeolocation(null);
      await page.goto(`${APP}/favicon.png`);
      await setPrefs(patch);
      await page.goto(`${APP}/`);
      // the first load in a fresh profile now and then never draws the map: load the page once more
      await page.locator('.maplibregl-canvas').waitFor({ timeout: 30000 }).catch(async () => {
        console.log('  (the map did not load: reloading)');
        await page.reload();
        await page.locator('.maplibregl-canvas').waitFor();
      });
      // the first-start Welcome card shows once: put it away (it would cover the map in every shot)
      const welcomeDone = page.locator('[data-test="welcome-done"]');
      if (await welcomeDone.count()) await welcomeDone.click();
      await page.waitForTimeout(4000);
      await ctx.setGeolocation({ latitude: GPS.lat, longitude: GPS.lon, accuracy: 5 });
      await settle(2500);
    };
    /** Open an app screen directly (the settings stay as last set). */
    const open = async (path, patch = {}) => {
      await page.goto(`${APP}/favicon.png`);
      await setPrefs(patch);
      await page.goto(`${APP}${path}`);
      await settle(1200, 20000);
    };
    const tapMap = (x, y) => page.touchscreen.tap(x, y);
    /** A real one-finger long-press (the map drops a new spot after 600 ms). */
    const longPress = async (x, y) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await page.waitForTimeout(1000);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    const toolbar = (name) => page.locator('.toolbar .tool', { hasText: name }).click();
    /** Scroll the visible page's content so this element is in view. */
    const scrollTo = async (locator, block = 'start') => {
      await locator.first().evaluate((el, b) => el.scrollIntoView({ block: b }), block);
      await page.waitForTimeout(700);
    };
    const visible = (sel) => page.locator(sel).filter({ visible: true });
    /** The forecast's menu (☰, top right): open it, and choose a row when one is named. */
    const openMenu = async (row) => {
      await visible('[data-test="menu-button"]').click();
      await visible('[data-test="menu"]').waitFor();
      if (row) await visible(`[data-test="${row}"]`).click();
    };
    const alertBtn = (text) => page.locator('ion-alert button', { hasText: text });
    const closeOverlays = async () => {
      for (const sel of ['ion-alert', 'ion-action-sheet']) {
        const o = page.locator(sel);
        if (await o.count()) await o.first().evaluate((el) => el.dismiss?.(null, 'cancel')).catch(() => {});
      }
      await page.waitForTimeout(500);
    };
    const want = (g) => !ONLY || ONLY.has(g);
    /** A tap where land overlaps opens "Which one?": pick the row whose name matches (no chooser: nothing to do). */
    const pickLand = async (name) => {
      await page.waitForTimeout(600);
      if (!(await page.locator('[aria-label="Which one?"]').count())) return;
      await page.locator('[data-test^="choose-land-"]', { has: page.locator('.nm', { hasText: name }) }).first().click();
      await page.locator('[data-test="land-card"]').waitFor();
    };

    // ------------------------------------------------------------------------ first start
    if (want('start')) {
      console.log('==> First start');
      await page.goto(`${APP}/`);
      await page.locator('[data-testid="disclaimer-scroll"]').waitFor();
      await page.waitForTimeout(800);
      await shot('start-disclaimer');
      await page.locator('[data-testid="disclaimer-scroll"]').evaluate((el) => el.scrollTo(0, el.scrollHeight));
      await page.waitForTimeout(800);
      await shot('start-disclaimer-accept');
      await page.locator('.accept').filter({ hasText: 'I understand and agree' }).click();
      await page.locator('.maplibregl-canvas').waitFor();
      await page.locator('[data-test="welcome-card"]').waitFor({ timeout: 30000 });
      await shot('start-welcome', { wait: 2500 });
    }

    console.log('==> Loading the demo data through Restore from a backup');
    await openMap();
    await toolbar('More');
    await page.getByText('Restore from a backup').waitFor();
    const chooser = page.waitForEvent('filechooser');
    await page.getByText('Restore from a backup').click();
    await (await chooser).setFiles(backupFile);
    await page.locator('ion-alert', { hasText: 'Restore this backup?' }).waitFor();
    if (want('settings')) await shot('backup-restore-confirm', { wait: 800 });
    await alertBtn('Restore').click();
    await page.locator('ion-alert', { hasText: 'Backup restored' }).waitFor();
    if (want('settings')) await shot('backup-restored', { wait: 800 });
    await page.locator('ion-alert', { hasText: 'Backup restored' }).locator('button', { hasText: 'OK' }).click();
    await page.waitForTimeout(800);

    // ------------------------------------------------------------------------ the map
    if (want('map')) {
      console.log('==> The map');
      await openMap();
      await shot('map-overview');
      await visible('[data-test="map-light"]').click();
      await shot('map-hunting-light');
      await page.getByRole('dialog', { name: 'Hunting light estimates' }).getByRole('button', { name: 'Close' }).click();
      const openTools = async () => { if (await visible('[data-test="fab-tools"]').count()) await visible('[data-test="fab-tools"]').click(); };

      await page.locator('[data-test="coord-pill"]').click();
      await page.locator('ion-action-sheet').waitFor();
      await shot('map-coordinates-menu', { wait: 900 });
      await closeOverlays();

      // Mark spot with the map not on you: where should the spot go?
      await openTools();
      await page.locator('[data-test="fab-mark"]').click();
      await page.locator('ion-action-sheet').waitFor();
      await shot('map-mark-where', { wait: 900 });
      await closeOverlays();

      await openTools();
      await page.locator('.fabs [aria-label="Map layers"]').click();
      await page.getByText('Basemap').first().waitFor();
      await shot('layers', { wait: 1200 });
      await scrollTo(visible('ion-content').locator('text=Legend'));
      await shot('layers-legend');

      await openMap({ basemap: 'imagery' });
      await shot('map-satellite');

      await page.emulateMedia({ colorScheme: 'dark' });
      await openMap({ appearance: 'dark', basemap: 'relief' });
      await shot('map-dark-relief');
      await page.emulateMedia({ colorScheme: 'light' });
    }

    // ------------------------------------------------------------------------ public land and parcels
    if (want('land')) {
      console.log('==> Public land and parcels');
      await openMap({ showWaypoints: false, showTracks: false, showShapes: false });
      await tapMap(...LAND_TAP);
      await page.locator('.map-card').waitFor();
      await pickLand(/WMA|Wildlife/);
      await shot('land-public-card', { wait: 1200 });
      await page.locator('[data-test="land-details"]').click();
      await page.waitForURL(/\/parcel\//);
      await shot('land-public-details', { wait: 1500 });

      // property lines with the demo spots; the land card below is opened with them hidden (LAND_TAP is near a spot's label)
      await openMap({ showParcels: true });
      await shot('land-parcel-lines');
      await openMap({ showParcels: true, showWaypoints: false, showTracks: false, showShapes: false });
      await tapMap(...LAND_TAP);
      await page.locator('.map-card').waitFor();
      // the tax parcel overlaps the public land here: "Which one?" lists each piece (by parcel ID or public land name)
      await page.locator('[aria-label="Which one?"]').waitFor({ timeout: 15000 });
      await shot('map-which-one', { wait: 900 });
      await pickLand(/^Parcel|Property lines/);
      await shot('land-parcel-card', { wait: 1200 });
      await page.locator('[data-test="land-details"]').click();
      await page.waitForURL(/\/parcel\//);
      await shot('land-parcel-details', { wait: 1500 });
      await scrollTo(visible('ion-content').getByText('Permission tracker'));
      await shot('land-permission-tracker');
      await scrollTo(visible('ion-content').getByText('Written permission', { exact: true }), 'center');
      await shot('land-written-permission');
      // to the bottom of the page: Show on map and Share location, with the parcel's facts above them
      await scrollTo(visible('ion-content').getByText('Share location'), 'center');
      await shot('land-parcel-location');

      await open('/contacts');
      await shot('land-contacts-empty');
      await open('/sources');
      await visible('[data-test="all-states"]').click();
      await scrollTo(visible('[data-test="all-states"]'));
      await shot('land-data-sources');
      await scrollTo(visible('ion-content').getByText('Your county sources'));
      await shot('land-add-county');
    }

    // ------------------------------------------------------------------------ search
    if (want('search')) {
      console.log('==> Search');
      await openMap({ showParcels: true });
      await page.locator('.top .search').click();
      const q = visible('input.q');
      await q.waitFor();
      await q.fill('36.0795, -84.8652');
      await shot('search-coordinates', { wait: 800 });
      await visible('.result').first().click();
      await page.locator('.map-card').waitFor();
      await settle(1500, 15000);
      await shot('search-pin');
      await page.locator('.map-card [aria-label="Remove pin"]').click();

      await page.locator('.top .search').click();
      await visible('input.q').fill('stand');
      await shot('search-spots', { wait: 1000 });
      await visible('input.q').fill(STATE_PARCEL_ID);
      await shot('search-parcel-id', { wait: 1200 });
      await visible('input.q').fill('Catoosa Wildlife Management Area');
      await visible('[data-test="search-online"]').click();
      await visible('ion-content').locator('.head', { hasText: 'Places' }).waitFor({ timeout: 20000 }).catch(() => {});
      await shot('search-places', { wait: 800 });
    }

    // ------------------------------------------------------------------------ spots
    if (want('spots')) {
      console.log('==> Spots');
      await openMap();
      // long-press empty map: a new spot
      await longPress(...LAND_TAP);
      await page.waitForURL(/\/spot\//);
      await page.waitForTimeout(1200);
      await visible('input.name').fill('Creek bottom camera');
      await shot('spot-new');
      await visible('.grid .cell').filter({ hasText: 'Trail Camera' }).click();
      await scrollTo(visible('.grid'));
      await shot('spot-type');
      await scrollTo(visible('ion-content').getByText('Location', { exact: true }));
      await shot('spot-location');
      await page.goBack();
      await page.waitForTimeout(800);

      await toolbar('Spots');
      const spotRow = (name) => page.locator('.row', { has: page.locator('.name', { hasText: name }) });
      await spotRow('Ridge stand').waitFor();
      await shot('spots-list', { wait: 1000 });
      await visible('ion-content').locator('ion-chip, .chip, button', { hasText: 'Harvest' }).first().click().catch(() => {});
      await shot('spots-list-filter', { wait: 800 });
      await visible('ion-content').locator('ion-chip, .chip, button', { hasText: 'All' }).first().click().catch(() => {});
      await page.waitForTimeout(600);

      await spotRow('Ridge buck').click();
      await visible('ion-content').getByText('Start navigation').waitFor();
      await scrollTo(visible('[data-test="game"]'));
      await shot('spot-harvest-game');
      await scrollTo(visible('[data-test="harvest"]'));
      await shot('spot-harvest-details');
      await page.goBack();
      await page.waitForTimeout(800);

      await spotRow('Ridge stand').locator('[aria-label^="More for Ridge stand"]').click();
      await page.locator('ion-action-sheet button', { hasText: 'Share' }).first().click();
      await page.locator('ion-alert').waitFor();
      await shot('spot-share', { wait: 900 });
      await closeOverlays();
      await spotRow('Ridge buck').locator('[aria-label^="More for Ridge buck"]').click();
      await page.locator('ion-action-sheet button', { hasText: 'Share' }).first().click();
      await page.locator('ion-alert').waitFor();
      await shot('spot-share-harvest', { wait: 900 });
      await closeOverlays();

      await spotRow('Ridge stand').click();
      await visible('ion-content').getByText('Start navigation').waitFor();
      // Notes with the Camera and Library buttons under Photos, then Navigate here with its three choices
      await scrollTo(visible('ion-content').getByText('Notes', { exact: true }));
      await shot('spot-notes-photos', { wait: 800 });
      await scrollTo(visible('ion-content').getByText('Navigate here', { exact: true }), 'center');
      await shot('spot-stand', { wait: 800 });
    }

    // ------------------------------------------------------------------------ navigate, measure, tracks, areas
    if (want('nav')) {
      console.log('==> Navigate, measure, tracks, areas');
      await openMap();
      await toolbar('Spots');
      const spotRow = (name) => page.locator('.row', { has: page.locator('.name', { hasText: name }) });
      await spotRow('Ridge stand').click();
      await visible('ion-content').getByText('Start navigation').click();
      await page.locator('.top').getByText('Ridge stand').waitFor({ timeout: 30000 });
      await settle(2000);
      await page.locator('.maplibregl-canvas').focus();
      for (let i = 0; i < 3; i++) {
        await page.keyboard.press('Minus');
        await page.waitForTimeout(700);
      }
      await settle(3000);
      await shot('navigate');
      await page.getByText('End', { exact: true }).filter({ visible: true }).click();
      await page.waitForTimeout(800);

      await openMap();
      await toolbar('Measure');
      for (const [x, y] of MEASURE_TAPS) {
        await tapMap(x, y);
        await page.waitForTimeout(400);
      }
      await shot('measure-distance', { wait: 800 });
      await page.locator('[data-test="measure-area"]').click();
      await shot('measure-area', { wait: 800 });
      await page.locator('.measure .mini', { hasText: 'Save' }).click();
      await page.locator('.measure-save input').fill('Lower bench');
      await shot('measure-save', { wait: 600 });
      await page.locator('.measure-save .mini', { hasText: 'Save' }).click();
      await page.waitForTimeout(800);
      await page.locator('.measure .mini', { hasText: 'Done' }).click().catch(() => {});

      await open('/areas');
      await shot('areas');
      // the measured area would clutter every later map shot (and hide under the Rub cluster pin): delete it again
      await page.locator('[aria-label^="More for Lower bench"]').filter({ visible: true }).click();
      await page.locator('ion-action-sheet button', { hasText: 'Delete' }).first().click();
      await alertBtn('Delete').click();
      await page.locator('[aria-label^="More for Lower bench"]').filter({ visible: true }).waitFor({ state: 'detached' });
      await settle(3000); // lets the web build's database save the delete before the next page load

      // the guides show the Android app's words here (the web app says to keep the screen on): the page takes itself for
      // the Android app while the Tracks screen and the Record question are made, then is the web app again
      const asAndroid = (on) => page.evaluate((v) => {
        const w = /** @type {any} */ (window);
        if (v) w.androidBridge = { postMessage() {} };
        else delete w.androidBridge;
      }, on);
      await openMap();
      await toolbar('More');
      await visible('ion-content').getByText('Tracks', { exact: true }).waitFor();
      await asAndroid(true);
      await visible('ion-content').getByText('Tracks', { exact: true }).click();
      await visible('ion-content').getByText('Tracks record in the background', { exact: false }).waitFor();
      await asAndroid(false);
      await settle(1200, 20000);
      await shot('tracks');
      await openMap();
      await asAndroid(true);
      await toolbar('Record');
      // the first time, Record asks before it starts (Start / Cancel, Don't ask again)
      await page.locator('ion-alert', { hasText: 'It keeps going with the screen off' }).waitFor();
      await asAndroid(false);
      await shot('track-record-ask', { wait: 900 });
      await alertBtn('Start').click();
      await page.locator('.pill.rec').waitFor();
      await shot('track-recording', { wait: 1200 });
      // Stop asks first: say Stop, or the recording runs on into every later map shot
      await toolbar('Stop');
      await alertBtn('Stop').click();
      await page.locator('.pill.rec').waitFor({ state: 'hidden', timeout: 15000 });
      await page.waitForTimeout(800);
      await closeOverlays();
    }

    // ------------------------------------------------------------------------ wind and hunt conditions
    if (want('wind')) {
      console.log('==> Wind and hunt conditions');
      await openMap();
      await page.locator('[aria-label="Scent cone"]').click();
      await page.locator('.pill.wind').first().waitFor({ timeout: 30000 });
      await settle(1500);
      await shot('wind-scent-cone');
      // no signal, with the saved forecast over an hour old (the page's clock run ahead): back online-or-not, the cone
      // keeps its wind from the saved copy and the label says so, with the time it was saved ("Wind as of 11:40 AM")
      wx.offline = true;
      await page.evaluate(() => {
        const w = /** @type {any} */ (window);
        w.__realNow = Date.now;
        Date.now = () => w.__realNow() + 90 * 60e3;
        window.dispatchEvent(new Event('online'));
      });
      await page.locator('[data-test="wind-asof"]').waitFor({ state: 'attached', timeout: 30000 });
      // the clock back at once (the label stays until the next refresh), so the GPS pill doesn't read the fix as old
      await page.evaluate(() => (Date.now = /** @type {any} */ (window).__realNow));
      await settle(2500);
      await shot('wind-scent-cone-saved');
      // signal back: the refresh finds the copy fresh again and the label goes
      wx.offline = false;
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await page.locator('[data-test="wind-asof"]').waitFor({ state: 'detached', timeout: 30000 });
      // with a spot picked: the cone starts there, the label says so, and the map brings it clear of the buttons
      await toolbar('Spots');
      await page.locator('.row', { has: page.locator('.name', { hasText: 'Ridge stand' }) }).locator('[data-test^="row-map-"]').click();
      await visible('[data-test="spot-card"]').waitFor({ timeout: 30000 });
      await page.locator('[data-test="wind-from"]', { hasText: 'Ridge stand' }).waitFor({ timeout: 30000 });
      await settle(2500);
      await shot('wind-scent-cone-spot');
      await visible('[data-test="spot-close"]').click();
      await page.locator('[data-test="wind-close"]').click();

      await openMap();
      await toolbar('Weather');
      await page.getByText('Legal light starts').waitFor();
      await page.getByText(/Wind from/).first().waitFor({ timeout: 30000 });
      await settle(1500);
      await shot('conditions');
      await scrollTo(visible('ion-content').getByText('Moon & solunar'));
      await shot('conditions-solunar');
      await scrollTo(visible('ion-content').getByText('Next 7 days'));
      await shot('conditions-week');
    }

    // ------------------------------------------------------------------------ offline areas
    if (want('offline')) {
      console.log('==> Offline maps');
      await openMap();
      await toolbar('More');
      await page.locator('[data-testid="row-offline-maps"]').filter({ visible: true }).click();
      await page.getByRole('button', { name: 'Download a new area' }).waitFor();
      await shot('offline-empty', { wait: 800 });
      await page.getByRole('button', { name: 'Download a new area' }).click();
      await page.locator('.panel').waitFor();
      await page.locator('.panel input').fill('Catoosa ridge');
      await page.locator('.panel .chips').first().getByText('Standard').click();
      await shot('offline-frame', { wait: 1200 });
      await page.locator('.panel').getByText('Download', { exact: true }).click();
      await page.waitForURL(/\/downloads/);
      await page.waitForTimeout(1500);
      await page.getByText(/Ready|Complete|Done|tiles/).first().waitFor({ timeout: 180000 }).catch(() => {});
      await settle(3000, 180000);
      await shot('offline-done');
    }

    // ------------------------------------------------------------------------ settings
    if (want('settings')) {
      console.log('==> Settings');
      await openMap();
      await toolbar('More');
      await page.getByText('Hunting', { exact: true }).waitFor();
      await shot('settings', { wait: 800 });
      await scrollTo(visible('ion-content').getByText('Your data'));
      await shot('settings-your-data');
      await scrollTo(visible('ion-content').getByText('Units & display'));
      await shot('settings-units');
      await scrollTo(visible('ion-content').getByText('Data', { exact: true }));
      await shot('settings-data');
      await scrollTo(visible('ion-content').getByText('Legal', { exact: true }));
      await shot('settings-data-legal');
      await scrollTo(visible('ion-content').getByText('Your data'));
      await visible('ion-content').getByText('Back up my data', { exact: true }).click();
      await page.locator('ion-alert').waitFor();
      await shot('backup-password', { wait: 900 });
      await closeOverlays();

      await open('/privacy');
      await shot('privacy');
      await open('/licenses');
      await shot('licenses');
      await open('/disclaimer');
      await shot('disclaimer');
    }

    // ------------------------------------------------------------------------ trail-cam forecast
    if (want('forecast') && fcServer) {
      console.log('==> Forecast');
      await open('/forecast');
      // not connected (A10): one question, three big choices; each opens its one short step on the Server screen
      await visible(PAIR.choices).waitFor();
      await shot('forecast-unpaired');
      await visible(PAIR.scan).click();
      await page.waitForURL(/\/forecast\/pair/);
      await visible(PAIR.stepScan).waitFor();
      await shot('forecast-pair', { wait: 800 });

      await visible(PAIR.otherWays).click();
      await visible(PAIR.type).click();
      await visible(PAIR.address).fill(FC_PUBLIC);
      await visible(PAIR.key).fill(FC_TOKEN);
      await scrollTo(visible(PAIR.address), 'center');
      await shot('forecast-manual');
      await visible('ion-content').getByRole('button', { name: PAIR.connect, exact: true }).click();
      await page.locator('ion-alert', { hasText: 'not safe on the internet' }).waitFor({ timeout: 30000 });
      await shot('forecast-http-strong-1', { wait: 900 });
      await alertBtn('Continue').click();
      await page.locator('ion-alert', { hasText: 'Send your key unencrypted?' }).waitFor();
      await shot('forecast-http-strong-2', { wait: 900 });
      await alertBtn('Cancel').click();
      await page.waitForTimeout(800);

      await open('/forecast/pair?way=paste');
      // the server's own "message to send to your phone" (plain.js pairingText), pasted whole
      const payload =
        "To connect my phone to my CheapHunter Forecast server: open CheapHunter, tap Forecast (if it's connected to a server already, tap " +
        'Server at the top right or in the ☰ menu there), then Someone sent me a key, and paste this whole message. It holds the admin access key: never send it ' +
        'to anyone else.\n\n' +
        JSON.stringify({ v: 1, kind: 'cheaphunter-forecast', url: FC_HOME, token: FC_TOKEN, role: 'admin' });
      await visible('textarea').fill(payload);
      await scrollTo(visible('textarea'), 'center');
      await shot('forecast-paste');
      await visible('ion-content').getByRole('button', { name: 'Connect', exact: true }).click();
      await page.locator('ion-alert', { hasText: 'Use an unencrypted connection?' }).waitFor({ timeout: 30000 });
      await shot('forecast-http-home', { wait: 900 });
      await alertBtn('Use http').click();
      await page.getByText(FORECAST_UP).first().waitFor({ timeout: 30000 });
      await page.locator('ion-toast').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
      await settle(1500);
      await shot('forecast');
      if (await visible('[data-test="day-chance"]').count()) { await scrollTo(visible('[data-test="day-chance"]'), 'center'); await shot('forecast-day-chance'); }
      if (await visible('[data-test="hour-chances"]').count()) { await scrollTo(visible('[data-test="hour-chances"]'), 'center'); await shot('forecast-hours'); }
      // Next 7 days: By day / Best first, and one row per day (weather, wind, shooting light), each one big button
      await scrollTo(visible('[data-test="week-ahead"]'), 'center');
      await shot('forecast-week', { wait: 600 });
      // tomorrow's row tapped: that day's light, weather and moon, deer by hour as counts, and its weather by hour
      await visible('[data-test="week-row"]').nth(1).click();
      await visible('[data-test="day-close"]').waitFor();
      await scrollTo(visible('[data-test="day-close"]'), 'start');
      await shot('forecast-day', { wait: 1200 });
      await visible('[data-test="day-close"]').click();
      if (process.env.SHOTS_EXTRA) {
        // for the forecast server's guides (its app-forecast-camera and app-forecast-dark): one camera, light and dark
        for (const [name, appearance] of [['forecast-camera', 'light'], ['forecast-dark', 'dark']]) {
          await open('/forecast', { appearance });
          await visible('[data-test="pick-cameras"]').selectOption({ label: 'Water hole' });
          await settle(1500);
          await shot(name);
        }
        await visible('[data-test="pick-cameras"]').selectOption('all');
        await settle(1500);
        await open('/forecast');
      }
      // the menu at the top right, then Server: the server's status and tools (A12)
      await openMenu('server-button');
      await page.waitForURL(/\/forecast\/pair/);
      await visible('[data-test="server-status"]').waitFor({ timeout: 30000 });
      await settle(1500);
      await scrollTo(visible('[data-test="server-status"]'));
      await shot('forecast-server');
      // Check for new versions on, with a made-up newer version (MOCK_UPDATE): the notice and the switch
      fc.update = true;
      await open('/forecast/pair');
      await visible('[data-test="update-notice"]').waitFor({ timeout: 30000 });
      await scrollTo(visible('[data-test="server-status"]'));
      await settle(1500);
      await shot('forecast-update-check');
      fc.update = false;
      // checking photos again after a better animal model (MOCK_RECHECK): the notice, the progress and Pause
      fc.recheck = true;
      await open('/forecast/pair');
      await visible('[data-test="recheck"]').waitFor({ timeout: 30000 });
      await scrollTo(visible('[data-test="recheck"]'));
      await settle(1500);
      await shot('forecast-recheck');
      fc.recheck = false;
      await open('/forecast');
      await page.getByText(FORECAST_UP).first().waitFor({ timeout: 30000 });
      // the menu open: Season log, I was at a camera, Upload photos, Server
      await settle(1200);
      await openMenu();
      await shot('forecast-log-visit');
      // I was at a camera open (A11): a camera and what was done picked; Cancel, so nothing is sent
      await visible('[data-test="log-visit"]').click();
      const vf = visible('[data-test="visit-form"]');
      await vf.waitFor();
      await vf.locator('[data-test="visit-where-select"]').selectOption('c:creek');
      await vf.getByRole('button', { name: 'Pulled the card' }).click();
      await page.evaluate(() => document.activeElement?.blur());
      await scrollTo(visible('[data-test="visit-section"]'));
      await settle(800);
      await shot('forecast-visit-form');
      await vf.locator('[data-test="visit-cancel"]').click();

      await open('/forecast/pair');
      await visible('ion-content').getByText('Connected', { exact: true }).waitFor();
      await shot('forecast-paired');
      // the admin's Share with someone screen, only looked at (no key is made)
      await visible('ion-content').getByText('Share with someone', { exact: true }).click();
      await page.waitForURL(/\/forecast\/share/);
      await settle(1500, 15000);
      await shot('forecast-share');
      // Trail-camera photos checked on a server that hasn't had the photos note accepted yet: the short note, word
      // for word from the server, with its box; nothing is made (the photos are unchecked again)
      await visible('#new-label').fill('Hunting buddy');
      await visible('input[aria-label="Trail-camera photos"]').click();
      await visible('[data-test="photos-note"]').waitFor();
      await scrollTo(visible('[data-test="photos-note"]'), 'center');
      await settle(800);
      await shot('forecast-share-photos-note');
      await visible('input[aria-label="Trail-camera photos"]').click();
      // a property owner's Privileged key: whose property, the checklist and its own note; nothing is made
      await visible('#new-label').fill('Clear Creek key');
      await visible('#new-relation').fill('Property owner');
      await visible('[data-test="tier-privileged"]').click();
      await visible('#new-places').selectOption('p2');
      await scrollTo(visible('[data-test="tier-privileged"]'), 'start');
      await settle(800);
      await shot('forecast-share-privileged');
      await visible('[data-test="tier-standard"]').click();

      // the server goes down: the saved copy shows
      fc.up = false;
      await open('/forecast');
      await page.locator('[data-test="saved-copy-banner"]').waitFor({ timeout: 30000 });
      await settle(1500, 15000);
      await shot('forecast-offline');
      fc.up = true;
    }

    // ------------------------------------------------------------------------ pairing (for the groups below)
    let paired = want('forecast');
    const pairWith = async (url, token = FC_TOKEN, role = 'admin') => {
      // forget the pairing first (a fresh start, as "Disconnect" would leave it), then pair with url
      await page.evaluate(() => localStorage.removeItem('CapacitorStorage.cheaphunter-forecast-server'));
      await open('/forecast/pair?way=paste');
      await visible('textarea').fill(JSON.stringify({ v: 1, kind: 'cheaphunter-forecast', url, token, role }));
      await visible('ion-content').getByRole('button', { name: 'Connect', exact: true }).click();
      const ask = page.locator('ion-alert', { hasText: 'Use an unencrypted connection?' });
      const best = page.getByText(FORECAST_UP).first();
      await ask.or(best).first().waitFor({ timeout: 30000 });
      if (await ask.isVisible()) await alertBtn('Use http').click();
      await best.waitFor({ timeout: 30000 });
      await settle(3000); // lets the web build's database save the http agreement before the next page load
    };
    const ensurePaired = async () => {
      if (paired && !fc.sameSite) return;
      fc.sameSite = false;
      await pairWith(FC_HOME);
      paired = true;
    };
    /** The Android app's look, with photos: paired with the app's own address, answered from the demo server. */
    const ensurePhoneLook = async () => {
      if (paired && fc.sameSite) return;
      fc.sameSite = true;
      await pairWith(APP);
      paired = true;
    };

    // ------------------------------------------------------------------------ photos & storage (admin key)
    if (want('storage') && fcServer) {
      console.log('==> Photos & storage');
      await ensurePaired();
      fc.importing = true;
      await page.evaluate(() => localStorage.setItem('shots-importing', '1'));
      await open('/forecast');
      await page.locator('[data-test="import-banner"]').filter({ visible: true }).waitFor({ timeout: 30000 });
      await page.locator('ion-toast').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
      await settle(1500, 15000);
      await shot('forecast-import-banner');
      await page.locator('[data-test="import-banner"]').filter({ visible: true }).click();
      await page.waitForURL(/\/forecast\/storage/);
      await visible('[data-test="live"]').waitFor({ timeout: 30000 });
      await settle(1500, 15000);
      await shot('storage');
      await scrollTo(visible('ion-content').getByText('Drive', { exact: true }));
      await shot('storage-drive');
      fc.importing = false;
      await page.evaluate(() => localStorage.removeItem('shots-importing'));
    }

    // ------------------------------------------------------------------------ season log (admin key; web: no photos)
    if (want('season') && fcServer) {
      console.log('==> Season log');
      await ensurePaired();
      await open('/forecast');
      await visible('[data-test="menu-button"]').waitFor({ timeout: 30000 });
      await openMenu('season-row');
      await page.waitForURL(/\/forecast\/season/);
      // it opens on Last 14 days; Calendar is a tap away
      await visible('[data-test="recent"]').waitFor({ timeout: 30000 });
      await visible('[data-test="view-calendar"]').click();
      await visible('[data-test="calendar"]').waitFor({ timeout: 30000 });
      await settle(1500, 15000);
      // the Cameras picker at the top, the month pickers over this month's calendar, then the photos of the day picked
      await scrollTo(visible('[data-test="season-title"]'));
      await shot('forecast-season');
      await scrollTo(visible('[data-test="day-panel"]'));
      await settle(1500, 15000);
      await shot('forecast-season-day');
      if (process.env.SHOTS_EXTRA) {
        // the web build's Last 14 days: text cards, no Wrong animal? (no photo to judge from)
        await visible('[data-test="range-14"]').click();
        await visible('[data-test="recent"]').waitFor({ timeout: 30000 });
        await scrollTo(visible('[data-test="cams"], [data-test="view-switch"]'));
        await settle(1200, 15000);
        await shot('forecast-season-recent-web');
      }
      // Last 14 days (it took over Recent activity) in the Android app's look: totals in visits, then the newest
      // visits with their photos and Wrong animal?
      await ensurePhoneLook();
      await open('/forecast/season');
      await visible('[data-test="recent"]').waitFor({ timeout: 30000 });
      await settle(2500, 20000);
      // no page heading on a range: start at the Cameras picker (or the switch, with one camera)
      await scrollTo(visible('[data-test="cams"], [data-test="view-switch"]'));
      await shot('forecast-activity', { wait: 1000 });
      // Custom: From and To under the switch (here the week before last), its days at once
      await visible('[data-test="range-custom"]').click();
      await visible('[data-test="custom-range"]').waitFor({ timeout: 15000 });
      const dayBack = (n) => page.evaluate((k) => {
        const t = document.querySelector('[data-test="custom-to"]').max.split('-').map(Number);
        const d = new Date(Date.UTC(t[0], t[1] - 1, t[2] - k));
        return d.toISOString().slice(0, 10);
      }, n);
      const [cf, ct] = [await dayBack(13), await dayBack(7)];
      await visible('[data-test="custom-to"]').fill(ct);
      await visible('[data-test="custom-from"]').fill(cf);
      await page.evaluate(() => document.activeElement?.blur());
      await settle(2500, 20000);
      await scrollTo(visible('[data-test="cams"], [data-test="view-switch"]'));
      await shot('forecast-season-custom', { wait: 1000 });
      // one animal picked over the calendar: its numbers, the month's line and the day follow it
      await visible('[data-test="view-calendar"]').click();
      await visible('[data-test="calendar"]').waitFor({ timeout: 15000 });
      await visible('[data-test="pills"]').getByRole('button', { name: /^Doe / }).click();
      await settle(1500, 15000);
      await scrollTo(visible('[data-test="month-nav"]'));
      await shot('forecast-season-animal', { wait: 1000 });
      // a card of several photos, full size: its own photos (Photo 2 of 5), and the visits' arrows at the top
      await open('/forecast/season');
      await visible('[data-test="recent"]').waitFor({ timeout: 30000 });
      await settle(2500, 20000);
      const many = page.locator('.gallery .cardbox').filter({ has: page.locator('[data-test="shot-photos"]'), visible: true }).first();
      await many.scrollIntoViewIfNeeded();
      await many.locator('button').first().click();
      await visible('[data-test="viewer-count"]').waitFor({ timeout: 15000 });
      await visible('[data-test="viewer-next"]').click();
      await settle(1500, 15000);
      await page.evaluate(() => document.activeElement?.blur());
      await shot('forecast-photo-viewer', { wait: 1000 });
    }

    // ------------------------------------------------------------------------ the Gallery (admin key, the Android app's look)
    if (want('gallery') && fcServer) {
      console.log('==> Gallery');
      await ensurePhoneLook();
      await open('/forecast');
      await visible('[data-test="menu-button"]').waitFor({ timeout: 30000 });
      await openMenu('gallery');
      await page.waitForURL(/\/forecast\/gallery/);
      const tiles = visible('[data-test="gallery-tile"]');
      await page.locator('.tile img.on').nth(8).waitFor({ timeout: 30000 });
      await settle(1500, 15000);
      await shot('forecast-gallery');
      await tiles.nth(3).click();
      await visible('[data-test="gallery-large"]').waitFor({ timeout: 30000 });
      await visible('[data-test="gallery-wrong-animal"]').waitFor({ timeout: 30000 });
      await settle(800, 15000);
      await shot('forecast-gallery-photo');
      await visible('[data-test="gallery-close"]').click();
      // one animal only, then its first photo with "Wrong animal?" open (nothing is picked in it)
      await visible('[data-test="gallery-animals"]').selectOption('buck');
      await visible('[data-test="gallery-animal"]').waitFor({ timeout: 30000 });
      await page.locator('.tile img.on').nth(5).waitFor({ timeout: 30000 });
      await settle(1500, 15000);
      await shot('forecast-gallery-animal');
      await tiles.nth(1).click();
      await visible('[data-test="gallery-large"]').waitFor({ timeout: 30000 });
      await visible('[data-test="gallery-wrong-animal"]').click();
      await visible('[data-test="fix-choices"]').waitFor({ timeout: 30000 });
      await shot('forecast-gallery-fix', { wait: 800 });
      await visible('[data-test="fix-close"]').click();
      await visible('[data-test="gallery-close"]').click();
      await visible('[data-test="gallery-every"]').click();
      await page.locator('.tile img.on').nth(8).waitFor({ timeout: 30000 });
      await visible('[data-test="gallery-select"]').click();
      for (const i of [0, 1, 3, 5]) await tiles.nth(i).click();
      await shot('forecast-gallery-select', { wait: 800 });
      await visible('[data-test="gallery-cancel"]').click();
      // the property owner's side: a Privileged key of the throwaway demo server, its menu and its Gallery with the notice
      const api = async (method, path, body) => {
        const r = await fetch(`${FC_LOCAL}/api/v1${path}`, { method, headers: { Authorization: `Bearer ${FC_TOKEN}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
        if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
        return r.json();
      };
      const { privileged_note } = await api('GET', '/share-keys');
      const made = await api('POST', '/share-keys', {
        label: 'Clear Creek key', tier: 'privileged', scopes: ['forecast', 'activity', 'photos', 'gallery', 'save', 'patterns', 'places'],
        properties: [2], privileged_ack: { accept: true, version: privileged_note.version },
      });
      await pairWith(APP, made.key ?? made.token, 'share');
      await open('/forecast');
      await openMenu();
      await shot('forecast-owner-menu', { wait: 800 });
      await visible('[data-test="gallery"]').click();
      await page.waitForURL(/\/forecast\/gallery/);
      await page.locator('.tile img.on').nth(5).waitFor({ timeout: 30000 });
      await settle(1500, 15000);
      await shot('forecast-owner-gallery');
      paired = false;
      fc.sameSite = false;
    }

    // ------------------------------------------------------------------------ Wrong animal? (admin key, demo server)
    // the picker under a day card, then a pick: the picker closes and the card shows the new animal at once (with its
    // small spinner until the server has it). The day is one with at least two visits, whatever today is: the newest
    // such day in the month shown (or the month before). The card is fixed back afterwards, so the throwaway demo
    // server ends as it was.
    if (want('fixanimal') && fcServer) {
      console.log('==> Wrong animal?');
      await ensurePhoneLook(); // Wrong animal? is only under a card's photo, and the web build shows none
      await open('/forecast');
      await visible('[data-test="menu-button"]').waitFor({ timeout: 30000 });
      await openMenu('season-row');
      await page.waitForURL(/\/forecast\/season/);
      await visible('[data-test="recent"]').waitFor({ timeout: 30000 });
      await visible('[data-test="view-calendar"]').click();
      await visible('[data-test="calendar"]').waitFor({ timeout: 30000 });
      await settle(1500, 15000);
      /** The newest day on the calendar with at least two visits (a cell reads its day, then its visits). */
      const busyDay = () => page.evaluate(() => {
        const cells = [...document.querySelectorAll('[data-test="calendar"] [data-d]')].filter((c) => c.offsetParent);
        const days = cells.map((c) => ({ d: c.dataset.d, v: Number((c.innerText.trim().split(/\s+/).slice(1).join('')) || 0) }));
        return days.filter((x) => x.v >= 2).map((x) => x.d).sort().pop() ?? null;
      });
      let day = await busyDay();
      if (!day) {
        await visible('[data-test="month-prev"]').click().catch(() => {});
        await settle(1200, 15000);
        day = await busyDay();
      }
      if (day) {
        await visible(`[data-test="calendar"] [data-d="${day}"]`).click();
        await settle(1500, 15000);
      }
      const fixOpen = visible('[data-test="fix-open"]').nth(1);
      await fixOpen.click();
      await visible('[data-test="fix-choices"]').waitFor({ timeout: 15000 });
      await scrollTo(visible('[data-test="fix-sheet"]'));
      await shot('forecast-fix-animal', { wait: 800 });
      if (process.env.SHOTS_EXTRA) {
        await visible('[data-test="fix-more"]').click();
        await shot('forecast-fix-animal-more', { wait: 400 });
        await visible('[data-test="fix-more"]').click();
      }
      const now = visible('[data-test="fix-sheet"] .pick[disabled]');
      const was = (await now.count()) ? await now.first().getAttribute('data-label') : null;
      // the server takes a moment to answer here, so the card's spinner is in the picture
      const slow = async (r) => { await new Promise((go) => setTimeout(go, 2500)); await r.fallback(); };
      await page.route('**/api/v1/corrections', slow);
      const pick = visible('[data-test="fix-sheet"] [data-label="doe"]:not([disabled])');
      await ((await pick.count()) ? pick : visible('[data-test="fix-sheet"] [data-label="buck"]')).click();
      // the picker has closed; the card says the new animal (its spinner shows until the server has it)
      const card = visible('.gallery .cardbox').nth(1);
      await scrollTo(card);
      await shot('forecast-fix-animal-saved', { wait: 150 });
      await visible('[data-test="fix-saving"]').waitFor({ state: 'detached', timeout: 15000 });
      await page.unroute('**/api/v1/corrections', slow);
      // fixed back as it was (tap Wrong animal? again and pick what it said)
      if (was) {
        await card.locator('[data-test="fix-open"]').click();
        await visible('[data-test="fix-choices"]').waitFor({ timeout: 15000 });
        const back = visible(`[data-test="fix-sheet"] [data-label="${was}"]`);
        if (!(await back.count())) await visible('[data-test="fix-more"]').click();
        await back.click();
        await visible('[data-test="fix-saving"]').waitFor({ state: 'detached', timeout: 15000 });
      }
      await settle(1500, 15000);
      // after Not an animal: more photos of the same stump, from the server itself: its own made-up stump and salt
      // block are added to the demo first (tools/screenshots/objects_demo.py; an older server's checkout has none)
      const objects = join(process.env.CHFORECAST, 'tools/screenshots/objects_demo.py');
      if (existsSync(objects)) {
        execFileSync(process.env.PYTHON ?? join(process.env.CHFORECAST, '.venv/bin/python'), [objects, join(work, 'fc-drive', 'CheapHunter')], { stdio: 'ignore' });
        await open('/forecast/season');
        await visible('[data-test="recent"]').waitFor({ timeout: 30000 });
        await settle(2500, 20000);
        const stump = page.locator('.gallery .cardbox').filter({ hasText: /Doe · 9:00 AM/, visible: true }).first();
        await scrollTo(stump);
        await stump.locator('[data-test="fix-open"]').click();
        await visible('[data-test="fix-sheet"] [data-label="none"]').click();
        await visible('[data-test="same"]').waitFor({ timeout: 15000 });
        await settle(1500, 15000);
        await scrollTo(visible('[data-test="same"]'));
        await shot('forecast-same-thing', { wait: 1200 });
      }
    }

    // ------------------------------------------------------------------------ upload photos (admin key)
    if (want('upload') && fcServer) {
      console.log('==> Upload photos');
      await ensurePaired();
      await open('/forecast/pair');
      await scrollTo(visible('[data-test="server-tools"]'));
      await settle(1200, 15000);
      await shot('forecast-server-tools');
      await visible('[data-test="upload-row"]').click();
      await page.waitForURL(/\/forecast\/upload/);
      await visible('[data-test="where"]').waitFor({ timeout: 30000 });
      await settle(1200, 15000);
      // the owner's default camera, picked already and tagged in the list (servers that keep one)
      await visible('select[data-test="camera"]').selectOption({ label: 'Water hole' });
      if (await visible('[data-test="make-default"]').count()) {
        await visible('[data-test="make-default"]').click();
        await visible('[data-test="make-default"]').waitFor({ state: 'detached', timeout: 15000 });
        await open('/forecast/pair');
        await open('/forecast/upload');
        await visible('[data-test="where"]').waitFor({ timeout: 30000 });
        await settle(1200, 15000);
      }
      await shot('forecast-upload');
      // three made-up photos (plain color, a made-up date in the file), named as a trail camera names them
      const photoDir = join(work, 'upload');
      mkdirSync(photoDir);
      const py = process.env.PYTHON ?? join(process.env.CHFORECAST, '.venv/bin/python');
      execFileSync(py, ['-I', '-c', [
        'import sys', 'from PIL import Image',
        'for i in range(3):',
        '    im = Image.new("RGB", (640, 480), (70 + 20 * i, 90, 60)); ex = Image.Exif(); ex[306] = "2026:11:2%d 07:1%d:00" % (i, i)',
        '    im.save(sys.argv[1] + "/IMG_%04d.JPG" % (i + 1), "JPEG", quality=80, exif=ex)',
      ].join('\n'), photoDir]);
      const chooser = page.waitForEvent('filechooser');
      await visible('[data-test="choose"]').click();
      await (await chooser).setFiles([1, 2, 3].map((i) => join(photoDir, `IMG_000${i}.JPG`)));
      await visible('[data-test="picked"]').waitFor({ timeout: 15000 });
      await scrollTo(visible('ion-content').getByText('Photos', { exact: true }));
      await shot('forecast-upload-picked', { wait: 800 });
      // the first upload to a storage asks to accept the server's warning about writing there
      await visible('[data-test="upload"]').click();
      await visible('[data-test="warning"]').waitFor({ timeout: 15000 });
      await scrollTo(visible('[data-test="warning"]'));
      await shot('forecast-upload-warning', { wait: 800 });
      await visible('[data-test="accept"]').check();
      await visible('[data-test="upload"]').click();
      await visible('[data-test="summary"]').waitFor({ timeout: 90000 });
      await scrollTo(visible('[data-test="summary"]'), 'center');
      await shot('forecast-upload-done', { wait: 800 });
    }

    // ------------------------------------------------------------------------ a place shared from another app
    // (the screen the Android app opens for it, lib/incomingLocation.ts; made-up spot on the checked public land)
    if (want('sharein')) {
      console.log('==> A shared place');
      await open('/spot/new?lon=-84.86520&lat=36.07950&name=Creek%20crossing&from=share');
      await visible('[data-test="see-on-map"]').waitFor({ timeout: 30000 });
      await shot('spot-shared', { wait: 1200 });
    }

    // ------------------------------------------------------------------------ server settings (admin key)
    if (want('serversettings') && fcServer) {
      console.log('==> Server settings');
      await ensurePaired();
      await open('/forecast/pair');
      await scrollTo(visible('[data-test="server-settings"]'), 'center');
      // the web app opens the server's own Settings page in a new tab, signed in with a one-time code
      const popup = ctx.waitForEvent('page', { timeout: 30000 });
      await visible('[data-test="server-settings"]').click();
      const pop = await popup;
      await pop.waitForLoadState('load').catch(() => {});
      await pop.waitForTimeout(5000);
      // its Cameras & properties tab (the Status tab would show the throwaway demo folder's path)
      await pop.getByText('Cameras & properties', { exact: true }).first().click();
      await pop.evaluate(() => window.scrollTo(0, 0));
      await pop.waitForTimeout(2000);
      await shot('forecast-server-settings', { page: pop });
      await pop.close();
    }

    // ------------------------------------------------------------------------ link a spot to a forecast camera (admin key)
    const spotRow = (name) => page.locator('.row', { has: page.locator('.name', { hasText: name }) });
    if (want('camlink') && fcServer) {
      console.log('==> Link to forecast camera');
      await ensurePaired();
      await openMap();
      await toolbar('Spots');
      await visible('[data-test="add-for-meadow"]').waitFor({ timeout: 30000 });
      await scrollTo(visible('.cams-head'), 'center');
      await shot('spots-cameras-without-spot');
      await spotRow('Creek camera').click();
      await visible('[data-test="camlink-suggest"]').waitFor({ timeout: 30000 });
      await scrollTo(visible('[data-test="camlink-section"]'), 'center');
      await shot('camlink-suggest');
      await visible('[data-test="camlink-open"]').click();
      await visible('[data-test="camlink-pick-creek"]').waitFor({ timeout: 30000 });
      await shot('camlink-picker', { wait: 800 });
      await visible('[data-test="camlink-pick-creek"]').click();
      await visible('[data-test="camlink-sits"]').waitFor({ timeout: 30000 });
      await settle(1500, 15000);
      await scrollTo(visible('[data-test="camlink-section"]'));
      await shot('camlink-panel');
      await scrollTo(visible('[data-test="camlink-server-place"]'), 'center');
      await shot('camlink-server');
      // which cameras watch the same spot (the demo's Creek crossing and Meadow, from the server's made-up map) and
      // how far it sees: the rows, then the Same spot as choices (closed with Cancel: nothing is changed)
      await visible('[data-test="camlink-view"]').waitFor({ timeout: 30000 });
      await scrollTo(visible('[data-test="camlink-range"]'), 'center');
      await shot('camlink-views');
      await visible('[data-test="camlink-view"]').click();
      await page.locator('ion-action-sheet').waitFor();
      await shot('camlink-views-choices', { wait: 900 });
      await page.locator('ion-action-sheet button', { hasText: 'Cancel' }).click();
      await page.waitForTimeout(600);
      if (await visible('[data-test="camlink-save"]').count()) {
        await visible('[data-test="camlink-save"]').click();
        await page.locator('ion-alert', { hasText: 'Save to the server?' }).waitFor();
        await shot('camlink-save-confirm', { wait: 900 });
        await alertBtn('Cancel').click(); // nothing is written to the server
      }
      await page.waitForTimeout(600);
    }

    // ------------------------------------------------------------------------ facing and field of view
    if (want('facing')) {
      console.log('==> Facing and field of view');
      await openMap({ lastCenter: [-84.8673, 36.0791], lastZoom: 17.5 });
      await shot('map-facing-cones');
      await openMap();
      await toolbar('Spots');
      await spotRow('Creek camera').click();
      await visible('[data-test="facing-section"]').waitFor();
      await page.waitForTimeout(1500);
      await scrollTo(visible('[data-test="facing-section"]'));
      await shot('spot-facing', { wait: 1500 });
      // Exact degrees and view width: the degrees and the field of view, folded away under the words
      await visible('[data-test="facing-exact"]').click();
      await scrollTo(visible('[data-test="facing-exact"]'));
      await shot('spot-facing-exact', { wait: 800 });
      await page.goBack();
      await page.waitForTimeout(800);
      await spotRow('Saddle blind').click();
      await visible('[data-test="facing-section"]').waitFor();
      await scrollTo(visible('[data-test="facing-section"]'));
      await shot('spot-facing-unset', { wait: 800 });
    }

    // ------------------------------------------------------------------------ stacked spots: a badge, and Which spot?
    if (want('stack')) {
      console.log('==> Stacked spots');
      // the badge sits about 100 px below the map center, clear of the center crosshair
      await openMap({ lastCenter: [-84.86708, 36.07955], lastZoom: 16 });
      await page.locator('.wp-group').first().waitFor({ timeout: 30000 }).catch(async (e) => {
        await page.screenshot({ path: join(work, 'stack-debug.png') });
        console.error('markers:', await page.locator('.wp-marker').count(), await page.evaluate(() => [...document.querySelectorAll('.wp-label')].map((x) => x.textContent).join('|')));
        throw e;
      });
      await shot('map-spots-stacked');
      await page.locator('.wp-group .wp-pin').first().click();
      await page.locator('[aria-label="Which spot?"]').waitFor();
      await page.evaluate(() => /** @type {any} */ (document.activeElement)?.blur()); // no keyboard focus ring in the picture
      await shot('map-which-spot', { wait: 900 });
      await page.locator('[data-test="chooser-cancel"]').click();
    }

    // ------------------------------------------------------------------------ a selected spot (its card on the map)
    if (want('select')) {
      console.log('==> Selected spot');
      await openMap();
      await toolbar('Spots');
      await spotRow('Creek camera').locator('[data-test^="row-map-"]').click();
      await visible('[data-test="spot-card"]').waitFor({ timeout: 30000 });
      await settle(2500);
      await shot('map-spot-selected');
      // the map dragged away from the picked spot: "Back to Creek camera" shows above the card; a tap flies back
      await page.mouse.move(60, 450);
      await page.mouse.down();
      for (let i = 1; i <= 12; i++) {
        await page.mouse.move(60 + i * 14, 450 - i * 12);
        await page.waitForTimeout(30);
      }
      await page.mouse.up();
      await page.locator('[data-test="spot-return"]').waitFor({ state: 'attached', timeout: 15000 });
      await settle(1500, 10000);
      await shot('map-spot-return');
      await page.locator('[data-test="spot-return"]').click({ force: true });
      await page.locator('[data-test="spot-return"]').waitFor({ state: 'detached', timeout: 15000 });
      await settle(1500, 10000);
      // Edit: the quick edit on the card (name, facing, field of view, All details); a map tap saves it (A14), so the
      // shot leaves it with Cancel
      await visible('[data-test="spot-edit"]').click();
      await visible('[data-test="spot-adjust-panel"]').waitFor();
      await settle(1500, 10000);
      await shot('map-spot-adjust');
      await visible('[data-test="quick-cancel"]').click();
      await page.waitForTimeout(800);
      // Move: drag the yellow knob a little; the crosshair and the "moved" chip follow (then Cancel)
      await toolbar('Spots');
      await spotRow('Creek camera').locator('[data-test^="row-map-"]').click();
      await visible('[data-test="spot-card"]').waitFor({ timeout: 30000 });
      await settle(1500, 10000);
      await visible('[data-test="spot-move"]').click();
      const knob = visible('[data-test="move-knob"]');
      await knob.waitFor();
      // Move glides the spot clear of the card first: grab the knob only once it holds still, else the press lands on
      // the map where the knob was (and nothing moves: no "moved" chip)
      let kb = await knob.boundingBox();
      for (let i = 0; i < 40; i++) {
        await page.waitForTimeout(150);
        const nb = await knob.boundingBox();
        const still = Math.abs(nb.x - kb.x) < 0.5 && Math.abs(nb.y - kb.y) < 0.5;
        kb = nb;
        if (still) break;
      }
      const kx = kb.x + kb.width / 2;
      const ky = kb.y + kb.height / 2;
      await page.mouse.move(kx, ky);
      await page.mouse.down();
      for (let i = 1; i <= 10; i++) {
        await page.mouse.move(kx + i * 5, ky - i * 3);
        await page.waitForTimeout(40);
      }
      await page.mouse.up();
      await visible('[data-test="move-chip"]').waitFor();
      await settle(1200, 8000);
      await shot('map-spot-move');
      await visible('[data-test="move-cancel"]').click();
      await page.waitForTimeout(600);
    }

    // ------------------------------------------------------------------------ the How-to screen and the help rows
    if (want('howto')) {
      console.log('==> How to');
      await open('/howto');
      await visible('input[aria-label="Search the how-tos"]').fill('camra direction');
      await shot('howto-search', { wait: 900 });
      await visible('[data-test="howto-result"]').first().click();
      await page.waitForURL(/\/howto\//);
      await shot('howto-article', { wait: 1200 });
      await openMap();
      await toolbar('More');
      await visible('[data-testid="row-howto"]').waitFor();
      await shot('settings-help', { wait: 800 });
    }

    // ------------------------------------------------------------------------ the GPS pill and the GPS page
    if (want('gps')) {
      console.log('==> GPS');
      await openMap();
      await visible('[data-test="gps-meter"]').waitFor({ timeout: 30000 });
      await shot('map-gps-pill', { clip: { x: 0, y: 0, width: VIEW.width, height: 200 } });
      await visible('[data-test="gps-meter"]').click();
      await page.waitForURL(/\/gps/);
      for (const acc of [9, 7, 6, 5]) {
        await ctx.setGeolocation({ latitude: GPS.lat, longitude: GPS.lon, accuracy: acc });
        await page.waitForTimeout(1500);
      }
      await shot('gps-page', { wait: 800 });
    }

  } finally {
    // to WebP (also after a failed run, so it keeps what it shot)
    console.log(`==> WebP (${WIDTH} px wide) in ${OUT}`);
    for (const name of shots) {
      const dst = join(OUT, `${name}.webp`);
      execFileSync('magick', [join(pngDir, `${name}.png`), '-filter', 'Lanczos', '-resize', `${WIDTH}x`, '-strip', '-quality', String(QUALITY), '-define', 'webp:method=6', dst]);
    }
    await ctx?.close().catch(() => {});
    // stop both servers; one that holds an open event stream may need a firmer stop
    const alive = (p) => { try { process.kill(-p.pid, 0); return true; } catch { return false; } };
    for (const p of [server, fcServer]) {
      try {
        if (p) process.kill(-p.pid);
      } catch {
        /* already gone */
      }
    }
    for (let i = 0; i < 20 && [server, fcServer].some((p) => p && alive(p)); i++) await new Promise((r) => setTimeout(r, 250));
    for (const p of [server, fcServer]) if (p && alive(p)) try { process.kill(-p.pid, 'SIGKILL'); } catch { /* gone */ }
    if (process.env.SHOTS_KEEP_WORK) console.log(`kept ${work}`);
    else rmSync(work, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
