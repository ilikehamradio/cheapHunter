// The server shell (dist-server, vite.server.config.ts) must never carry the phone app's map, land, parcel, owner,
// contacts or tracks code, SQLite, or a third-party host: served from the forecast server, that would be the server
// showing landowner data or contacting outside services its privacy notes don't list (server CLAUDE.md rules 1, 3, 6).
// Two checks: the build's module list (dist-server/.modules, written by vite.server.config.ts) holds none of the
// forbidden source files, and no built file names a forbidden host. Fails (exit 1) naming what it found.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] || 'dist-server';

/** Source files and packages that must never be in the shell (paths as the module list has them). */
export const FORBIDDEN_MODULES = [
  /\/src\/lib\/(landData|parcelLand|landCard|landShade|sources|publicLand|newJersey|db|regions|tracking|mapOffline|basemaps|elevation|geocode|markups|navigation)\.ts$/,
  /\/src\/lib\/platform\/(sql|sqlCapacitor|migrateExpo)\.ts$/,
  /\/src\/map\//,
  /\/src\/views\/(MapPage|ContactsPage|ParcelPage|TracksPage|WaypointPage|WaypointsPage|AreasPage|DownloadsPage|LayersPage|SearchPage|SourcesPage)\.vue/,
  /\/src\/components\/(ParcelCard|OfficialRecordButton|PermissionDocs|FacingMiniMap|MapToolbar|AreaSelectPanel)\.vue/,
  /\/node_modules\/(maplibre-gl|jeep-sqlite|sql\.js|@capacitor-community\/(sqlite|background-geolocation))\//,
];

/**
 * Hosts the phone app contacts that the server's privacy notes don't list. (Open-Meteo isn't here: the server itself
 * gets its weather there, and the forecast screens show its required attribution link.)
 */
export const FORBIDDEN_HOSTS = ['arcgis', 'nationalmap.gov', 'api.weather.gov', 'nominatim', 'tile.openstreetmap', 'usgs.gov/arcgis', 'maps.googleapis'];

export function check(dir) {
  const hits = [];
  const list = join(dir, '.modules');
  if (!existsSync(list)) hits.push(`${list}: missing (build with vite.server.config.ts)`);
  else for (const m of readFileSync(list, 'utf8').split('\n').filter(Boolean)) if (FORBIDDEN_MODULES.some((r) => r.test(m))) hits.push(`module ${m}`);
  const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
  const all = walk(dir);
  for (const f of all.filter((f) => /\.(js|mjs|css|html|json)$/.test(f))) {
    const text = readFileSync(f, 'utf8').toLowerCase();
    for (const h of FORBIDDEN_HOSTS) if (text.includes(h)) hits.push(`${f}: ${h}`);
  }
  for (const f of all.filter((f) => f.endsWith('.wasm'))) hits.push(`${f}: a WebAssembly file`);
  return { hits, files: all.length };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { hits, files } = check(dir);
  if (hits.length) {
    console.error('The server shell must not include these (see scripts/build/checkServerBundle.mjs):\n' + hits.join('\n'));
    process.exit(1);
  }
  console.log(`Server shell bundle check: ${files} files, nothing phone-only in it.`);
}
