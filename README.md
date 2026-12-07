# Cheap Hunter

An offline hunting map built on **free public government data**:
property lines with owner names and mailing addresses, public land, topo/satellite basemaps, wind and sun/moon times. Everything
you download stays on the phone and works with no cell signal.

> **Disclaimer: provided as-is, no warranty, no liability.** Land ownership, property lines, owner contact details, public-land boundaries, maps, navigation, weather and sun/moon times come from third-party and government sources and **may be out of date, incomplete or wrong**. Property lines are approximate and **not a legal survey**. This app does **not** give you permission to enter or hunt any land; always get landowner permission, confirm boundaries on the ground, and follow all trespass and hunting laws. Use it entirely at your own risk. The authors are not liable for any damages, injury, trespass, citation or other loss arising from its use. See [LICENSE](LICENSE) (GPL-3.0: "THERE IS NO WARRANTY FOR THE PROGRAM") and the full disclaimer shown in the app on first launch.

## Features

| Area | What it does |
|---|---|
| Private land | Parcel boundaries, owner name, mailing address, acreage, value, legal description, and other land the same owner holds. Tap a parcel for a quick card; open Details for the full record. |
| Landowner outreach | Permission tracker per parcel (not contacted / letter sent / called / waiting / granted / denied), phone and notes, map coloring by status, and a pre-addressed hunting-permission letter you can share or copy. |
| Public land | PAD-US (USGS) federal, state, local and NGO land, colored by agency (BLM, USFS, NPS, FWS, state, trust…), with public-access status. Closed-access land gets a dashed outline. |
| Offline areas | Frame an area and download basemap tiles (Topo, Satellite, Shaded Relief) plus all parcel and public-land data inside it. Areas you browse while online are also saved automatically. |
| Waypoints | 20 hunting icons (stand, blind, trail cam, scrape, rub, bedding, food, harvest, turkey, waterfowl, hog…), notes, and photos. Long-press the map to drop one. |
| Navigate | Go to any waypoint on foot, UTV or truck: a direction arrow, distance, and the terrain on the way (climb, descent, steepest grade, elevation profile, how far above or below you the target is). ETA accounts for the terrain. The map can stay north up or turn with you. Truck mode can hand off to your map app for roads. |
| Tracks | Background GPS track recording, distance, duration, and show/hide per track. |
| Measure | Distance and area tools; save a measurement as a named hunt area or route. |
| Wind & scent | NWS hourly wind, and a downwind scent cone drawn from your position or any waypoint. The last forecast is cached, so the cone still works offline. |
| Hunt times | Legal shooting light, sunrise/sunset, moon phase, solunar major/minor periods, and a 7-day rating. All calculated on-device. |
| Search | Owner name, parcel ID, waypoints, coordinates (decimal or DMS), towns, and online owner lookup for the state the map is centered on. |
| Coordinates | Decimal, DMS, and MGRS (tap the coordinate pill to cycle). |
| Export | GPX of waypoints, tracks, and saved areas. |

## Data sources (all public)

| Data | Source |
|---|---|
| Basemaps | USGS The National Map: Topo, Imagery (NAIP), Shaded Relief. Public domain, so offline caching is allowed. |
| Public land | USGS PAD-US 4.x (Fee Managers) |
| Terrain | USGS 3DEP elevation (≈30 m grid), stored with each offline area and for the stretch you navigate |
| Parcels + owners | 14 statewide layers. South: TX, FL, NC, WV, MS, TN, AR. Elsewhere: CO, CT, MA, MT, VT, WI, NJ (owner redacted). See [docs/STATE_COVERAGE.md](docs/STATE_COVERAGE.md) for all 50 states |
| State hunting land | Tennessee TWRA wildlife management areas |
| Weather | National Weather Service, api.weather.gov (no key needed) |

**Other states:** many states have no statewide parcel layer, but most counties publish one. Go to *More → Data sources*,
paste the county's ArcGIS REST layer URL (`…/FeatureServer/0` or `…/MapServer/N`), and the app detects the owner, mailing,
acreage and parcel-ID fields automatically.

**Known data limits**
- Public land records list a name and **mailing address**. Phone numbers and emails are not public record. The permission letter covers this gap.
- New Jersey redacts owner names (Daniel's Law). Boundaries and owner mailing street are still included.
- Arkansas publishes owner names but no mailing addresses.
- Tennessee's statewide layer has owner names but no mailing address. Each parcel links to its state TPAD tax record, which shows the address. The record opens in the browser; the TPAD site turns away automated requests, so the app doesn't fetch it in the background. Davidson, Shelby, Knox, Hamilton and a few other counties aren't in the statewide layer; add their county layers as custom sources.
- Texas disables `query` on its service, so Cheap Hunter uses `identify` instead. Owner search in Texas only covers areas you've downloaded or browsed.
- Boundaries are assessor-grade, not surveys.

## Tests

```bash
npm test             # unit + component tests (Vitest, Vue Test Utils, real SQL on node:sqlite)
npm run test:live    # contract tests against the real government services (needs network)
npm run typecheck
npm run check-sources -- tx   # print a live sample record from one (or every) data source
```

Tests live in `tests/` and cover geo math, owner-name parsing, every data source's normalization, ArcGIS paging and identify fallback, sync logic, offline tiles, weather, solunar, settings, track recording, icon names, the disclaimer gate and the map cards.

## Running it

Cheap Hunter is a Vue 3 + Ionic app packaged for Android with Capacitor. You need Node 22+, the Android SDK (Android Studio's setup wizard puts it in `~/Android/Sdk`) and an emulator or a phone with USB debugging.

```bash
npm install
npm run android      # boots the emulator if needed, starts Vite, installs + opens the app
npm run dev          # or just the web app in a desktop browser (no GPS tracking / camera)
```

`npm run android` loads the app from the Vite dev server, so code edits show up on the device right away. Gradle only runs again when something native changed (plugins, the `android/` project, `capacitor.config.ts`). In VS Code, *Run & debug on Android emulator* does the same and attaches the debugger to the app's WebView; `chrome://inspect` works too.

Release build by hand: `npm run build && npx cap sync android && (cd android && ./gradlew assembleRelease)`.

## Releases and Obtainium

Every push to `master` runs the tests, builds a signed APK and publishes it as a new **GitHub Release** (`v1.0.<build number>`), which is what Obtainium follows. Just push; there's nothing to tag or bump. Pull requests build an APK artifact without releasing.

- The version is set automatically per build (`1.0.<run number>`). `android/app/build.gradle` derives Android's `versionCode` from it, so every release installs as an update.
- Release APKs are signed with one key, stored outside the repo in `~/.config/cheaphunter-release/` and in the repo's Actions secrets (`scripts/release/set-github-secrets.sh`). **Back that folder up.** If the key is lost, installed copies can't be updated; users would have to uninstall and lose their data.

**Adding it to Obtainium:** *Add App* → `https://github.com/ilikehamradio/cheapHunter`. The repo is private, so first add a GitHub personal access token in Obtainium (*Settings → GitHub → Personal access token*, read-only access to this repo's contents). Without one Obtainium can't see private releases.

## How offline works

- **Land data** is fetched on a fixed z13 tile grid (~5 km squares) from each source's ArcGIS REST endpoint, normalized to a
  common schema (`src/lib/sources.ts` field maps), and stored in SQLite (`src/lib/db.ts`). Each tile is fetched once per
  source, so overlapping downloads share data. Deleting an area keeps tiles another area still needs.
- **Basemaps** are downloaded as raster tiles into app storage. The map asks for tiles through a custom `chtile://`
  protocol: a tile on disk is served from there, anything else falls back to the USGS server.
- **Map labels** use a glyph file bundled with the app, so labels render offline too.

## Layout

```
src/views/          pages (Ionic + vue-router, see src/router.ts)
  MapPage.vue       main map
  ParcelPage.vue    property details, contact tracker, permission letter
  DownloadsPage.vue offline areas
  ConditionsPage.vue wind, sun/moon, solunar
  Search, Waypoints, Waypoint, Tracks, Contacts, Sources, Layers, More, Disclaimer pages
src/components/     map cards, disclaimer gate, owner lookup, permission docs, ui/ building blocks
src/map/            MapLibre layers and markers
src/lib/
  sources.ts        government data source registry + field mapping
  landData.ts       ArcGIS query/identify, normalization, SQLite storage
  basemaps.ts       USGS basemaps, style, tile downloader, offline tile protocol
  elevation.ts      3DEP elevation grids, profiles, terrain-aware ETA
  regions.ts        offline-area download orchestration
  weather.ts        NWS forecast + offline cache
  solunar.ts        sun/moon/solunar math
  tracking.ts       background GPS track recording
  markups.ts        waypoints, shapes, landowner contacts, GPX export
  platform/         thin wrappers over the Capacitor plugins (SQLite, files, HTTP, GPS, share)
android/            the Capacitor Android project (committed; app id com.cheaphunter.app)
```

## Not yet done / next steps

- Downloads run in the WebView. If the OS suspends the app mid-download, resume it from *Offline Areas*.
- State hunting-unit (GMU) boundaries vary by state and aren't wired in yet. They could be added as more `public`-kind sources.
- No accounts or cloud sync. All data lives on the device.

## License

Copyright (C) 2026 ilikehamradio

Cheap Hunter is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. It is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See [LICENSE](LICENSE) for the full text.

Map tiles, parcel records, public-land boundaries and weather come from the government services listed above under their own terms. They're fetched by the app at runtime and aren't part of this repository or covered by this license. Property lines are approximate and not a legal survey.
