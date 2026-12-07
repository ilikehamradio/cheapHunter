# Cheap Hunter

An offline hunting map built on **free public government data**:
property lines with owner names and mailing addresses, public land, topo/satellite basemaps, wind and sun/moon times. Everything
you download stays on the phone and works with no cell signal.

> **Disclaimer: provided as-is, no warranty, no liability.** Land ownership, property lines, owner contact details, public-land boundaries, maps, navigation, weather and sun/moon times come from third-party and government sources and **may be out of date, incomplete or wrong**. Property lines are approximate and **not a legal survey**. This app does **not** give you permission to enter or hunt any land; always get landowner permission, confirm boundaries on the ground, and follow all trespass and hunting laws. Use it entirely at your own risk. The authors are not liable for any damages, injury, trespass, citation or other loss arising from its use. See [LICENSE](LICENSE) (GPL-3.0: "THERE IS NO WARRANTY FOR THE PROGRAM") and the full disclaimer shown in the app on first launch.

## Screenshots

<sub>Demo data at Catoosa WMA, Tennessee: the waypoints and track are made up.</sub>

<table>
<tr><td align="center" valign="top"><img src="docs/screenshots/map.png" width="160" alt="Waypoints, a saved hunt area and a track"><br><sub>Waypoints, a saved hunt area and a track</sub></td><td align="center" valign="top"><img src="docs/screenshots/public-land.png" width="160" alt="Tap public land for who manages it"><br><sub>Tap public land for who manages it</sub></td><td align="center" valign="top"><img src="docs/screenshots/navigation.png" width="160" alt="Navigate to a waypoint, with terrain profile"><br><sub>Navigate to a waypoint, with terrain profile</sub></td><td align="center" valign="top"><img src="docs/screenshots/measure.png" width="160" alt="Measure distance"><br><sub>Measure distance</sub></td><td align="center" valign="top"><img src="docs/screenshots/scent-cone.png" width="160" alt="Wind scent cone"><br><sub>Wind scent cone</sub></td></tr>
<tr><td align="center" valign="top"><img src="docs/screenshots/waypoint.png" width="160" alt="Waypoint editor"><br><sub>Waypoint editor</sub></td><td align="center" valign="top"><img src="docs/screenshots/waypoints.png" width="160" alt="Waypoints list"><br><sub>Waypoints list</sub></td><td align="center" valign="top"><img src="docs/screenshots/hunt-wx.png" width="160" alt="Hunt conditions: wind, legal light, solunar"><br><sub>Hunt conditions: wind, legal light, solunar</sub></td><td align="center" valign="top"><img src="docs/screenshots/layers.png" width="160" alt="Map layers"><br><sub>Map layers</sub></td><td align="center" valign="top"><img src="docs/screenshots/satellite-dark.png" width="160" alt="Satellite basemap, dark mode"><br><sub>Satellite basemap, dark mode</sub></td></tr>
</table>

## Install

Cheap Hunter isn't in the Play Store or App Store. You install it straight from this page's
[Releases](https://github.com/ilikehamradio/cheapHunter/releases), and a free helper app keeps it up to date.

| Phone | Helper app | What you need |
|---|---|---|
| **Android** 7+ | [Obtainium](https://github.com/ImranR98/Obtainium) | Just the phone. About 5 minutes. |
| **iPhone** (iOS 15+) | [SideStore](https://sidestore.io) | A computer and USB cable **once**, a free Apple account, Wi-Fi. About 20–30 minutes. |

Your maps, waypoints, tracks and permission slips stay on the phone and carry over through every update.
To move to a new phone (Android ↔ iPhone works too), use *Settings → Back up my data* on the old one and
*Restore from a backup* on the new one.

### Android (Obtainium)

**1. Install Obtainium.** On your phone, open the
[Obtainium releases page](https://github.com/ImranR98/Obtainium/releases/latest), download
`app-arm64-v8a-release.apk` (nearly every modern phone; if it won't install, use `app-armeabi-v7a-release.apk`)
and open it. Android asks you to allow your browser to install apps: tap **Settings**, turn on
**Allow from this source**, go back and tap **Install**. Open Obtainium; allow notifications so it can tell you about updates.

**2. Add Cheap Hunter.** Tap **+ Add**. In **App source URL** enter

```
https://github.com/ilikehamradio/cheapHunter
```

and tap the **+** next to it.

<p>
<img src="docs/install/android-1-add.png" width="220" alt="Obtainium's app list with the Add button at the bottom right">
<img src="docs/install/android-2-url.png" width="220" alt="Add app screen with the Cheap Hunter GitHub address typed in">
<img src="docs/install/android-3-install.png" width="220" alt="Cheap Hunter page in Obtainium, latest version shown, Install button at the bottom right">
</p>

**3. Install.** Tap **Install**. The first time, Android asks to let Obtainium install apps: turn on
**Allow from this source** and press back. Then tap **Install** in the "Install this app?" box.

<p>
<img src="docs/install/android-4-allow.png" width="220" alt="Install unknown apps: Allow from this source switched on for Obtainium">
<img src="docs/install/android-5-confirm.png" width="220" alt="Install this app? Cheap Hunter, with Cancel and Install buttons">
</p>

**4. Google Play Protect** may say *App scan recommended* because the app isn't from the Play Store.
Tap **Scan app**, wait for *This app looks safe*, then tap **Install**.

<p>
<img src="docs/install/android-6-scan.png" width="220" alt="Play Protect: App scan recommended, with Scan app button">
<img src="docs/install/android-7-safe.png" width="220" alt="Play Protect: This app looks safe, with Install button">
<img src="docs/install/android-8-done.png" width="220" alt="Obtainium app list now showing Cheap Hunter installed">
</p>

Done: Cheap Hunter is in your app drawer.

**Updates:** Obtainium checks in the background and sends a notification when there's a new version; tap it
(or open Obtainium and tap **Update**). To check right away, pull down on Obtainium's app list.

> Coming from an older Cheap Hunter you installed by hand? Install over it the same way; your data is kept.
> If Android says the app "conflicts with an existing package", that copy was signed differently: back up
> first (*Settings → Back up my data*; on older versions, export GPX), uninstall it, install from Obtainium,
> then *Restore from a backup*.

### iPhone (SideStore)

Apple only allows apps from the App Store unless they're signed with an Apple account. SideStore does that
signing on your phone with **your own free Apple account**, so you need a computer **once** to set it up;
after that, installs and updates happen on the phone. The full illustrated guide is at
[docs.sidestore.io](https://docs.sidestore.io/docs/installation/prerequisites); the short version:

**1. On the iPhone:** install **LocalDevVPN** from the App Store, open it and tap **Connect** (allow the VPN
configuration when asked). SideStore needs this VPN switched on whenever it installs or refreshes apps. It
doesn't send your traffic anywhere; it only loops back to the phone itself.

**2. On a computer** (Mac, Windows, or Linux), install **iloader** from the
[SideStore prerequisites page](https://docs.sidestore.io/docs/installation/prerequisites).
Windows also needs iTunes, and Linux needs `usbmuxd`. Then:
1. Plug the iPhone in with a USB cable. On the phone, tap **Trust** and enter your passcode.
2. Open iloader, sign in with your Apple account (case-sensitive), select your iPhone and choose **Install SideStore (Stable)**.

You're done with the computer.

**3. Back on the iPhone:**
1. **Settings → General → VPN & Device Management**, tap your Apple account under *Developer App* → **Trust**.
2. **Settings → Privacy & Security → Developer Mode** → on. The phone restarts; confirm **Turn On** afterwards.
3. Make sure **LocalDevVPN** is connected, open **SideStore** and sign in with the same Apple account.
4. In SideStore's **My Apps** tab, tap the **7 DAYS** button next to SideStore once. If it asks about a
   certificate, tap **Yes** / **Refresh Now**.

**4. Add Cheap Hunter.** In SideStore open the **Sources** tab, tap **+** and enter:

```
https://github.com/ilikehamradio/cheapHunter/releases/latest/download/sidestore-source.json
```

Then open **Browse** (or the Cheap Hunter source), tap **Cheap Hunter → Free / Get**. Wait for it to finish;
it appears on your home screen. On first launch, allow **Location** (*Allow While Using App*; if iOS later asks to
*Change to Always Allow*, say yes so track recording keeps going with the screen off),
and allow **Motion & Orientation** when you first use the compass so the map can turn the way you face.

> **No SideStore source?** You can also download `cheap-hunter-1.0.x.ipa` from the
> [latest release](https://github.com/ilikehamradio/cheapHunter/releases/latest) in Safari, then in SideStore's
> **My Apps** tap **+** and pick the file. Updates then have to be done the same way, so the source is easier.

**Keeping it working (free Apple account rules):**
- Apps signed with a free account **expire after 7 days**. SideStore refreshes them in the background when
  LocalDevVPN is connected and you're on Wi-Fi; open SideStore and tap **Refresh All** in **My Apps** at least once a week to be safe.
  If an app does expire it just won't open until refreshed; **your data is not lost**.
- A free account can have **3 sideloaded apps** at once, and SideStore counts as one.
- **Updates:** SideStore shows an update badge in **My Apps** when a new version is released; tap **Update**.
- After a big iOS update, SideStore may need a new *pairing file*; see SideStore's
  [docs](https://docs.sidestore.io) (it's one more run of iloader on the computer).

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
| Backup & export | One-file backup of everything you made (waypoints and photos, tracks, shapes, landowner contacts, permission documents, settings) that restores on any phone, Android or iPhone. GPX export for other map apps. |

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

## Releases (for maintainers)

Every push to `master` runs the tests, then builds a signed Android APK and an unsigned iOS `.ipa` (on a GitHub macOS runner), and publishes them as a new **GitHub Release** (`v1.0.<build number>`) together with `sidestore-source.json`, the feed SideStore follows. Just push; there's nothing to tag or bump. Pull requests build both apps as artifacts without releasing. Work on a branch off `master` and open a PR to get a build without a release. If the iOS build fails, the Android release still goes out, and SideStore keeps offering the last good iOS version.

- The version is set automatically per build (`1.0.<run number>`). `android/app/build.gradle` derives Android's `versionCode` from it, and the iOS build gets it as `MARKETING_VERSION`, so every release installs as an update.
- Release APKs are signed with one key, stored outside the repo in `~/.config/cheaphunter-release/` and in the repo's Actions secrets (`scripts/release/set-github-secrets.sh`). **Back that folder up.** If the key is lost, installed copies can't be updated; users would have to uninstall and lose their data.
- The `.ipa` is deliberately unsigned: SideStore re-signs it with each user's own Apple account. `scripts/release/sidestore-source.mjs` writes the feed (permission texts come from `ios/App/App/Info.plist`).
- **iOS smoke test:** the *iOS simulator smoke test* workflow (run it by hand from the Actions tab, on any branch) builds for the iPhone simulator, launches the app and saves screenshots plus the console log as an artifact.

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
  backup.ts         back up / restore user data (one .zip, merged on restore)
  platform/         thin wrappers over the Capacitor plugins (SQLite, files, HTTP, GPS, share)
android/            the Capacitor Android project (committed; app id com.cheaphunter.app)
ios/                the Capacitor iOS project (Swift Package Manager; same app id)
docs/install/       screenshots for the install guide
docs/screenshots/   app screenshots for this README
```

## Not yet done / next steps

- Downloads run in the WebView. If the OS suspends the app mid-download, resume it from *Offline Areas*.
- State hunting-unit (GMU) boundaries vary by state and aren't wired in yet. They could be added as more `public`-kind sources.
- No accounts or cloud sync. All data lives on the device.

## License

Copyright (C) 2026 ilikehamradio

Cheap Hunter is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. It is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See [LICENSE](LICENSE) for the full text.

Map tiles, parcel records, public-land boundaries and weather come from the government services listed above under their own terms. They're fetched by the app at runtime and aren't part of this repository or covered by this license. Property lines are approximate and not a legal survey.
