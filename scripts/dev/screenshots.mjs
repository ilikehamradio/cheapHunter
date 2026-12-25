#!/usr/bin/env node
/**
 * Re-take the README screenshots (docs/screenshots/*.png) from made-up demo data. See README → Screenshots.
 *
 *   npm run build:web && node scripts/dev/screenshots.mjs [OUT_DIR]      (default: docs/screenshots)
 *
 * - Serves dist/ with `vite preview` on 127.0.0.1 (it only reads) and drives a headless Chromium with a fresh,
 *   throwaway profile at a phone-sized viewport. Nothing is signed in to and nothing personal is sent.
 * - Demo spots, a track and a hunt area are loaded through the app's own "Restore from a backup", from a backup
 *   this script builds in memory. All of it is made up.
 * - The demo location is public land only: inside the Gila Wilderness (Gila National Forest, New Mexico), a large
 *   national forest wilderness open to hunting. Every point below, and the whole visible map, lies inside
 *   VERIFIED_BBOX, checked against PAD-US 4.1 (Fee managers: only "Gila National Forest", USFS, no holes) and the
 *   USFS Basic Ownership layer (only "USDA Forest Service" land). New Mexico has no built-in parcel layer, and
 *   property lines are switched off anyway, so no private parcel can appear.
 * - Map tiles, land data, elevation and weather come from the same public government services the app uses;
 *   requests to any other host are blocked. The weather service's "nearest town" is dropped from its answer, so
 *   the Weather screen shows the coordinates (inside the public land) instead of a town outside it, and its wind
 *   is replaced by a made-up 5 mph from the southwest, so the scent cone shows even on a calm day.
 *
 * Needs Node.js, npm and ImageMagick 7 (`magick`). Playwright and its headless Chromium are installed on first
 * run into ~/.cache/cheaphunter-screenshots (override with SHOTS_TOOLS=/some/dir), never into this repo.
 * Other settings: SHOTS_PORT (default 4174), SHOTS_KEEP_PNG=1 keeps the full-size shots next to the output.
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strToU8, zipSync } from 'fflate';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = resolve(process.argv[2] ?? join(ROOT, 'docs/screenshots'));
const TOOLS = process.env.SHOTS_TOOLS ?? join(homedir(), '.cache/cheaphunter-screenshots');
const PORT = Number(process.env.SHOTS_PORT ?? 4174);
const APP = `http://127.0.0.1:${PORT}`;
const ZONE = 'America/Denver'; // the demo location's time zone

/** Phone viewport (CSS px), status bar and gesture bar insets; shots are scaled to OUT_SIZE. */
const VIEW = { width: 360, height: 800 };
const INSETS = { top: 26, bottom: 16 };
const OUT_SIZE = '300x667';

// ---------------------------------------------------------------------------------------------- demo data
/** Checked public land: [west, south, east, north]. Every demo point and the visible map must stay inside. */
const VERIFIED_BBOX = [-108.58, 33.24, -108.32, 33.36];
/** Map view for the map shots (zoom 14: about 1.4 km across). */
const CENTER = { lat: 33.275, lon: -108.445, zoom: 14 };
/** Where "you" are: the blue dot, beside camp. */
const GPS = { lat: 33.27005, lon: -108.44818 };

const DAY = 86400e3;
const T0 = Date.UTC(2026, 10, 14, 14, 0); // made-up dates in November 2026
const SPOTS = [
  { id: 'demo-camp', name: 'Camp', icon: 'camp', lat: 33.27051, lon: -108.44843, at: 0 },
  { id: 'demo-stand', name: 'Ridge stand', icon: 'stand', lat: 33.27672, lon: -108.44358, at: 1,
    notes: 'Works on a S or SW wind. Walk in along the creek, up the spur.' },
  { id: 'demo-blind', name: 'Saddle blind', icon: 'blind', lat: 33.27913, lon: -108.44221, at: 2 },
  { id: 'demo-scrape', name: 'Scrape line', icon: 'scrape', lat: 33.27356, lon: -108.44586, at: 3 },
  { id: 'demo-bedding', name: 'North-face bedding', icon: 'bedding', lat: 33.28092, lon: -108.44148, at: 4 },
  { id: 'demo-spring', name: 'Spring', icon: 'water', lat: 33.26782, lon: -108.44393, at: 5 },
  { id: 'demo-rub', name: 'Rub cluster', icon: 'rub', lat: 33.27859, lon: -108.44629, at: 6 },
  { id: 'demo-sighting', name: 'Buck sighting', icon: 'sighting', lat: 33.27644, lon: -108.44757, at: 7,
    game: 'deer', game_subtype: 'buck', notes: 'Crossed the spur at first light, heading up the draw.' },
];
const ICON_COLORS = { camp: '#ef6c00', stand: '#8d5524', blind: '#556b2f', scrape: '#a0522d', bedding: '#7cb342', water: '#0288d1', rub: '#6d4c41', sighting: '#1e88e5' };
const TRACK = [
  [33.27005, -108.44818], [33.27051, -108.44843], [33.27177, -108.44757], [33.27303, -108.44672],
  [33.27392, -108.44564], [33.27518, -108.44457], [33.27600, -108.44400], [33.27672, -108.44358],
];
const AREA = [[-108.44564, 33.28038], [-108.44071, 33.28164], [-108.44049, 33.27751], [-108.44436, 33.27600]];
/** Measure: points tapped on screen (CSS px), on empty map left of the spots and below the GPS pill. */
const MEASURE_TAPS = [[50, 230], [95, 320], [60, 420], [85, 480]];
/** Tap here (CSS px) for the public-land card: empty map, no marker. */
const LAND_TAP = [80, 200];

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
    ...SPOTS.map((p) => [p.lat, p.lon]), ...TRACK, ...AREA.map(([lo, la]) => [la, lo]), [GPS.lat, GPS.lon],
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
  }));
  const started = T0 + 6 * DAY + 3600e3;
  let distance = 0;
  for (let i = 1; i < TRACK.length; i++) distance += haversine(TRACK[i - 1], TRACK[i]);
  const track_points = TRACK.map(([lat, lon], i) => ({ track_id: 'demo-track', t: started + i * 60e3, lat, lon, alt: null, acc: 5 }));
  const backup = {
    format: 'cheap-hunter-backup',
    version: 1,
    created: T0 + 7 * DAY,
    tables: {
      waypoints,
      tracks: [{ id: 'demo-track', name: 'Walk in to the stand', color: '#ff3b30', started, ended: started + TRACK.length * 60e3, distance, visible: 1 }],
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
  execFileSync('npx', ['playwright', 'install', 'chromium-headless-shell'], { cwd: TOOLS, stdio: 'ignore' });
  return createRequire(join(TOOLS, 'package.json'))('playwright');
}

/** Hosts the app needs for these screens: map tiles, elevation, PAD-US land data, weather. Everything else is blocked. */
const ALLOWED_HOSTS = new Set(['127.0.0.1', 'basemap.nationalmap.gov', 'elevation.nationalmap.gov', 'services.arcgis.com', 'api.weather.gov']);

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

// ---------------------------------------------------------------------------------------------- shooting
async function main() {
  checkInside();
  if (!existsSync(join(ROOT, 'dist/index.html'))) throw new Error('no dist/: run npm run build:web first');
  execFileSync('magick', ['-version'], { stdio: 'ignore' });
  const { chromium } = playwright();

  const work = mkdtempSync(join(tmpdir(), 'ch-shots-'));
  const pngDir = join(work, 'png');
  mkdirSync(pngDir);
  mkdirSync(OUT, { recursive: true });
  const backupFile = join(work, 'demo-backup.zip');
  writeFileSync(backupFile, demoBackup());

  console.log(`==> Serving dist/ on ${APP}`);
  const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
    cwd: ROOT, stdio: 'ignore', detached: true,
  });
  let ctx;
  try {
    for (let i = 0; i < 60; i++) {
      if (await fetch(APP).then((r) => r.ok, () => false)) break;
      await new Promise((r) => setTimeout(r, 500));
    }
    ctx = await chromium.launchPersistentContext(join(work, 'profile'), {
      headless: true, viewport: VIEW, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
      colorScheme: 'light', timezoneId: ZONE, locale: 'en-US', permissions: ['geolocation'],
    });
    await ctx.addInitScript(PHONE_CHROME);
    await ctx.route('**/*', async (route) => {
      const u = new URL(route.request().url());
      if (!ALLOWED_HOSTS.has(u.hostname)) {
        if (process.env.SHOTS_DEBUG) console.error('blocked', u.href);
        return route.abort();
      }
      // the forecast's "nearest town" would name a place outside the public land: show coordinates instead
      if (u.hostname === 'api.weather.gov' && u.pathname.startsWith('/points/')) {
        const res = await route.fetch();
        const body = await res.json();
        if (body?.properties) delete body.properties.relativeLocation;
        return route.fulfill({ response: res, json: body });
      }
      // a calm day draws no scent cone: the wind is always a made-up 5 mph from the southwest (the rest is live)
      if (u.hostname === 'api.weather.gov' && u.pathname.includes('/forecast')) {
        const res = await route.fetch();
        const body = await res.json();
        for (const p of body?.properties?.periods ?? []) Object.assign(p, { windSpeed: '5 mph', windDirection: 'SW' });
        return route.fulfill({ response: res, json: body });
      }
      return route.continue();
    });
    const page = ctx.pages()[0] ?? (await ctx.newPage());
    if (process.env.SHOTS_DEBUG) page.on('console', (m) => console.error('console:', m.text().slice(0, 300)));
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: INSETS });

    // requests in flight, to wait until the map and land data have loaded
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
    const shots = [];
    const shot = async (name) => {
      await page.screenshot({ path: join(pngDir, `${name}.png`), animations: 'disabled' });
      shots.push(name);
      console.log(`  ${name}`);
    };

    /** Open the map fresh at CENTER with these settings; the GPS fix only arrives once the map is placed. */
    const openMap = async (patch = {}) => {
      await ctx.setGeolocation(null);
      await page.goto(`${APP}/favicon.png`);
      await page.evaluate((p) => {
        const k = 'CapacitorStorage.cheaphunter-settings';
        localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) || '{}'), ...p }));
      }, {
        acceptedDisclaimerVersion: 4, lastCenter: [CENTER.lon, CENTER.lat], lastZoom: CENTER.zoom, lastBearing: 0,
        lastFollow: 'off', showParcels: false, appearance: 'light', basemap: 'topo', ...patch,
      });
      await page.goto(`${APP}/`);
      await page.locator('.maplibregl-canvas').waitFor();
      // the first-start Welcome card shows once: put it away (it would cover the map in every shot)
      const welcomeDone = page.locator('[data-test="welcome-done"]');
      if (await welcomeDone.count()) await welcomeDone.click();
      await page.waitForTimeout(4000);
      await ctx.setGeolocation({ latitude: GPS.lat, longitude: GPS.lon, accuracy: 5 });
      await settle(2500);
    };
    const tapMap = (x, y) => page.touchscreen.tap(x, y);
    const toolbar = (name) => page.locator('.toolbar .tool', { hasText: name }).click();

    console.log('==> Loading the demo data through Restore from a backup');
    await openMap();
    await toolbar('More');
    const chooser = page.waitForEvent('filechooser');
    await page.getByText('Restore from a backup').click();
    await (await chooser).setFiles(backupFile);
    await page.locator('ion-alert button', { hasText: 'Restore' }).click();
    await page.locator('ion-alert', { hasText: 'Backup restored' }).locator('button', { hasText: 'OK' }).click();
    await page.waitForTimeout(800);

    console.log('==> Shooting');
    await openMap();
    await shot('map');

    await tapMap(...LAND_TAP);
    await page.locator('.map-card').waitFor();
    await page.waitForTimeout(1200);
    await shot('public-land');
    // its details page (public land only: property lines are off, and none exist here)
    await page.locator('[data-test="land-details"]').click();
    await page.waitForURL(/\/parcel\//);
    await page.waitForTimeout(1500);
    await shot('public-land-details');
    await page.goBack();
    await page.waitForTimeout(800);
    await page.locator('[data-test="land-close"]').click();

    await toolbar('Measure');
    for (const [x, y] of MEASURE_TAPS) {
      await tapMap(x, y);
      await page.waitForTimeout(400);
    }
    await page.waitForTimeout(800);
    await shot('measure');
    await page.locator('.measure .mini', { hasText: 'Done' }).click();

    await page.locator('[aria-label="Scent cone"]').click();
    await page.locator('.pill.wind').first().waitFor({ timeout: 30000 });
    await settle(1500);
    await shot('scent-cone');
    await page.locator('[aria-label="Scent cone"]').click();

    await toolbar('Spots');
    const spotRow = (name) => page.locator('.row', { has: page.locator('.name', { hasText: name }) });
    await spotRow('Ridge stand').waitFor();
    await page.waitForTimeout(1000);
    await shot('waypoints');

    // the spot editor, on a sighting with its game filled in
    await spotRow('Buck sighting').click();
    await page.getByText('Start navigation').filter({ visible: true }).waitFor();
    // scroll so the type grid and the game (Deer, Buck) are in view
    await page.locator('[data-test="subtypes"]').filter({ visible: true }).evaluate((el) => el.scrollIntoView({ block: 'end' }));
    await page.waitForTimeout(1000);
    await shot('waypoint');
    await page.goBack();

    await spotRow('Ridge stand').click();
    await page.getByText('Start navigation').filter({ visible: true }).waitFor();
    await page.waitForTimeout(600);
    await page.getByText('Start navigation').filter({ visible: true }).click();
    await page.locator('.top').getByText('Ridge stand').waitFor({ timeout: 30000 });
    await settle(2000);
    // following starts zoomed right in: zoom out (around you) to show the way to the stand
    await page.locator('.maplibregl-canvas').focus();
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('Minus');
      await page.waitForTimeout(700);
    }
    await settle(3000);
    await shot('navigation');
    await page.getByText('End', { exact: true }).filter({ visible: true }).click();
    await page.waitForTimeout(800);

    await openMap();
    await toolbar('Weather');
    await page.getByText('Legal light starts').waitFor();
    await page.getByText(/Wind from/).first().waitFor({ timeout: 30000 });
    await settle(1500);
    await shot('hunt-wx');

    await openMap();
    await page.locator('.fabs [aria-label="Map layers"]').click();
    await page.getByText('Basemap', { exact: false }).first().waitFor();
    await page.waitForTimeout(1200);
    await shot('layers');

    await page.emulateMedia({ colorScheme: 'dark' });
    await openMap({ appearance: 'dark', basemap: 'imagery' });
    await shot('satellite-dark');
    await page.emulateMedia({ colorScheme: 'light' });

    console.log(`==> Scaling to ${OUT_SIZE} in ${OUT}`);
    for (const name of shots) {
      const src = join(pngDir, `${name}.png`);
      const dst = join(OUT, `${name}.png`);
      execFileSync('magick', [src, '-filter', 'Lanczos', '-resize', `${OUT_SIZE}!`, '-strip', '-colors', '256', '-define', 'png:compression-level=9', dst]);
      if (process.env.SHOTS_KEEP_PNG) execFileSync('cp', [src, join(OUT, `${name}@2x.png`)]);
    }
  } finally {
    await ctx?.close().catch(() => {});
    try {
      process.kill(-server.pid); // vite and its children
    } catch {
      /* already gone */
    }
    rmSync(work, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
