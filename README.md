# Cheap Hunter

An offline hunting map built on **free public government data**:
property lines, public land, topo/satellite basemaps, wind and sun/moon times. Everything you download stays on
the phone and works with no cell signal.

For private land the app keeps **lines only**: no owner names, addresses or values are stored or shown anywhere.
To find out who owns a tract, each parcel has an **official record** button that opens the county's or state's own
website in your browser.

> **Disclaimer: provided as-is, with no warranty, no guarantee of accuracy whatsoever, and no liability.** Property lines, parcel records, public-land boundaries, maps, GPS, compass, navigation, weather and sun/moon times come from third-party and government sources the authors don't control or check, and **any of it may be out of date, incomplete or wrong**. Property lines are approximate and **not a legal survey**. The official-record buttons only open **official county or state record sites** (some run by their vendors) that the authors don't run and aren't affiliated with. Cheap Hunter is an independent project, not affiliated with or endorsed by USGS, the National Weather Service, OpenStreetMap, any state wildlife or GIS agency, county, or the sites it links to. This app does **not** give you permission to enter or hunt any land and is not legal advice; always get landowner permission, confirm boundaries on the ground, and follow all trespass, hunting and privacy laws. Use it entirely at your own risk; you assume all risk and are solely responsible for what you do with it. To the fullest extent permitted by law, the authors, contributors and distributors are not liable for any damages, injury, trespass, citation or other loss arising from its use. See [LICENSE](LICENSE) (GPL-3.0: "THERE IS NO WARRANTY FOR THE PROGRAM") and the full disclaimer shown in the app on first launch.

## Screenshots

<sub>Demo data at Catoosa WMA, Tennessee: the spots, track and private parcels are made up.</sub>

<table>
<tr><td align="center" valign="top"><img src="docs/screenshots/map.png" width="160" alt="Spots, a saved hunt area and a track"><br><sub>Spots, a saved hunt area and a track</sub></td><td align="center" valign="top"><img src="docs/screenshots/public-land.png" width="160" alt="Tap public land for who manages it"><br><sub>Tap public land for who manages it</sub></td><td align="center" valign="top"><img src="docs/screenshots/parcel.png" width="160" alt="Private land: lines, acreage and a link to the official record"><br><sub>Private land: lines, acreage and a link to the official record</sub></td><td align="center" valign="top"><img src="docs/screenshots/navigation.png" width="160" alt="Navigate to a spot, with terrain profile"><br><sub>Navigate to a spot, with terrain profile</sub></td></tr>
<tr><td align="center" valign="top"><img src="docs/screenshots/measure.png" width="160" alt="Measure distance"><br><sub>Measure distance</sub></td><td align="center" valign="top"><img src="docs/screenshots/scent-cone.png" width="160" alt="Wind scent cone"><br><sub>Wind scent cone</sub></td><td align="center" valign="top"><img src="docs/screenshots/waypoint.png" width="160" alt="Spot editor"><br><sub>Spot editor</sub></td><td align="center" valign="top"><img src="docs/screenshots/waypoints.png" width="160" alt="Spots list"><br><sub>Spots list</sub></td></tr>
<tr><td align="center" valign="top"><img src="docs/screenshots/hunt-wx.png" width="160" alt="Hunt conditions: wind, legal light, solunar"><br><sub>Hunt conditions: wind, legal light, solunar</sub></td><td align="center" valign="top"><img src="docs/screenshots/layers.png" width="160" alt="Map layers"><br><sub>Map layers</sub></td><td align="center" valign="top"><img src="docs/screenshots/satellite-dark.png" width="160" alt="Satellite basemap, dark mode"><br><sub>Satellite basemap, dark mode</sub></td></tr>
</table>

## Install

Cheap Hunter isn't in the Play Store or App Store. There are two ways to get it:

- **The web app**: open a link, add it to your home screen, done. Works on **any phone**, nothing to install.
- **The full app (Android only)**: installed from this page's [Releases](https://github.com/ilikehamradio/cheapHunter/releases),
  kept up to date by a free helper app. Adds track recording with the screen off, and
  "open with Cheap Hunter" for coordinates other apps send you.

On iPhone and iPad, use the web app. (Had the old sideloaded iPhone app? It no longer gets updates: back up in it, delete it, add the web app and restore there.)

| Phone | How | What you need |
|---|---|---|
| **Any** (iPhone, iPad or Android) | [Web app](#web-app-any-phone) | Just the phone. About 1 minute. |
| **Android** 7+ | Full app, with [Obtainium](https://github.com/ImranR98/Obtainium) | Just the phone. About 5 minutes. |

Your maps, spots, tracks and permission slips stay on the phone and carry over through every update.
To move to a new phone (Android app ↔ iPhone web app works too), use *Settings → Back up my data* on the old one and
*Restore from a backup* on the new one.

### Web app (any phone)

Cheap Hunter also runs in the phone's browser and installs to the home screen like an app:

**https://ilikehamradio.github.io/cheapHunter/**

**iPhone** (Safari):

1. Open the link in **Safari**. Tap the **menu** button by the address bar, then **Share**.
   (On older iOS, the **Share** button is right on Safari's toolbar.)
2. In the share sheet tap **View More** if needed, then **Add to Home Screen**.
3. Leave **Open as Web App** on and tap **Add**.
4. Open **Cheap Hunter** from the home screen, agree to the notice, and **Allow** location.
   Tap the locate button once to allow the **compass** (Motion & Orientation) too.

<p>
<img src="docs/install/web-iphone-1-menu.png" width="170" alt="Safari's menu over the Cheap Hunter page, with Share at the top">
<img src="docs/install/web-iphone-2-share.png" width="170" alt="Share sheet for Cheap Hunter with Add to Home Screen in the list">
<img src="docs/install/web-iphone-3-add.png" width="170" alt="Add to Home Screen: name Cheap Hunter, Open as Web App switched on, Add button">
<img src="docs/install/web-iphone-4-home.png" width="170" alt="Home screen with the Cheap Hunter icon">
<img src="docs/install/web-iphone-5-location.png" width="170" alt="Cheap Hunter asking to use your location, with Allow">
</p>

**Android** (Chrome):

1. Open the link in **Chrome**, tap the **⋮** menu, then **Add to Home screen**.
2. Choose **Install**, then **Install** again.
3. Open **Cheap Hunter** from the home screen (or app drawer), agree to the notice, and allow location.

<p>
<img src="docs/install/web-android-1-menu.png" width="170" alt="Chrome menu over the Cheap Hunter map, with Add to Home screen">
<img src="docs/install/web-android-2-add.png" width="170" alt="Add to home screen: Install or Create shortcut">
<img src="docs/install/web-android-3-install.png" width="170" alt="Install app: Cheap Hunter, with Install button">
<img src="docs/install/web-android-4-app.png" width="170" alt="Cheap Hunter running full screen from its home-screen icon">
</p>

Always open it from the home-screen icon rather than the browser: that gives it the full screen and keeps
its data together.

It updates itself whenever it's opened with signal and works offline after that: map, property lines,
public land, spots, offline areas, heading-up, Hunt Wx. Compared with the full app:

- **Track recording stops when the screen locks** or you switch apps (browsers don't get GPS in the background).
- It can't appear in the phone's share sheet / "open with" lists.
- Everything is stored in the browser's storage for the web app. Very large offline downloads use a lot of
  memory on older phones: download the areas you hunt rather than whole counties, and use
  *Settings → Back up my data* now and then.
- No automatic backup: browsers don't let web apps save files on their own (iPhone or Android), so it's in the Android app only.
- The web app and the full app keep **separate** data. To switch, back up in one and restore in the other.
- iPhone, if location stops working: *Settings → Privacy & Security → Location Services → Safari Websites →
  While Using the App*.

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

## Features

Everything below works offline unless it says otherwise. A few things only work in the full Android app; they're marked **(Android app)**.

### The map

- **Basemaps:** USGS Topo, Satellite (NAIP imagery) and Shaded Relief. Switch them under *Map layers*.
- **Layers:** turn private parcels, public land, acreage labels, spots, tracks, saved areas and permission-status coloring on or off. Set private-parcel shading anywhere from "lines only" to solid. A legend explains the public-land colors.
- **Your location:** the locate button cycles through *follow me, heading up* (the map turns with the way you face), *follow me, north up* and *off*. Panning the map stops following. Tap the compass to turn north back up.
- **Coordinate pill:** the top-left pill shows the coordinates at the center of the map. Tap it for the share menu (see [Sharing locations](#sharing-locations)).
- **Coordinate formats:** decimal degrees, degrees-minutes-seconds or MGRS. Pick one in *Settings*, or cycle from the coordinate pill.

### Land

- **Private land:** property lines, acreage, parcel ID and county. No owner information from land records is kept or shown. Tap a parcel, then **Who owns this?** to open the county's or state's own record site in your browser.
- **Public land:** USGS PAD-US federal, state, local and NGO land, colored by agency (BLM, USFS, NPS, FWS, state, trust…), with who manages it and whether it's open to the public. Closed-access land gets a dashed outline. Tennessee also shows TWRA wildlife management areas.
- **Permission tracker:** on any parcel, track where you stand with the landowner (not contacted, letter sent, called, waiting, granted, denied). You can add a name, phone, email and notes that you type yourself. Parcels can be colored on the map by status, and *Settings → Landowner contacts* lists them all.
- **Written permission:** keep signed permission slips with the parcel, as photos (camera or library) or PDFs. View them in the field, or share one if a warden asks.
- **Your county's data:** where a state has no statewide parcel layer, add your county's layer under *Settings → Data sources* (see [Data sources](#data-sources-all-public)).

### Spots

Spots are your marked places: stands, blinds, cameras, scrapes, rubs, bedding, food, water, sightings, harvests, parking, gates and more (20 types, each with its own icon).

- **Make one:**
  - Long-press the map.
  - Tap the marker-plus button to mark where you're standing.
  - Tap *Add spot* on the Spots screen and type or paste coordinates. Pasting "36.07, -84.86" into either box fills both.
  - Tap *Save spot* on a search result or on a location someone sent you.
- **What a spot holds:** name, type, notes, as many photos as you like (camera or library; tap one to see it full size) and its coordinates, which you can edit.
- **On a spot's screen:**
  - Navigate to it.
  - See how far it is and which way from you.
  - Show it on the map.
  - Draw the scent cone from it.
  - **Copy coordinates** to the clipboard (in your chosen format).
  - **Share** it.
- **Spots list:** filter by type. Each row shows the type, distance and direction from the map center, the date, and how many photos it has, with buttons to share it, show it on the map or delete it.

### Sharing locations

- **Share a spot:** tap the share button on the Spots list or on a spot's screen. A checklist shows what the spot has: name, type, coordinates with a map link, notes, date marked, and photos. Uncheck anything you don't want to send, then pick an app from your phone's share sheet (texts, email, Signal…). Photos are re-saved first, so their hidden data (GPS position, camera model, times) doesn't go with them. Some states restrict sharing game locations or trail-camera images during the season; check yours.
- **Share where you are:** tap the coordinate pill.
  - *Take photo & share* stamps the coordinates and time onto the picture, so they arrive even through apps that drop the message text.
  - *Attach image & share* does the same with a photo you already have.
  - *Share coordinates* sends them as text with a Google Maps link.
  - *Copy coordinates* puts them on the clipboard.
- **Share a parcel's location:** from a parcel's details. It sends the location only, never owner information.
- **Open a location someone sent you (Android app):** Cheap Hunter shows up for geo: links, Google, Apple and OpenStreetMap map links, and coordinates in a text message (decimal, N/W style, DMS or MGRS). Use *Share* or *Open with*, or select the text and pick Cheap Hunter. The spot opens on the map with the land there, ready to save. Google short links (maps.app.goo.gl) need a signal to look up where they point.

### Navigate

- Go to any spot on foot, by UTV or by truck. You get a direction arrow, live distance, and the terrain on the way: climb, descent, steepest grade, an elevation profile, and how far above or below you the target sits.
- The ETA accounts for the terrain.
- The map can stay north up or turn with you.
- Truck mode can hand off to your usual map app (Waze, Organic Maps, Google Maps…) for road directions.
- Works with no signal: the line and distance are worked out on the phone.

### Measure

Tap **Measure** on the toolbar, then add points:

- **Tap the map** anywhere.
- **Tap a spot** on the map to measure from or to its exact position.
- **Tap Spot** to pick *My location* or a spot from a list, nearest first.

Mix them freely, e.g. stand → truck, or your location → a scrape. The readout shows the total distance and, when an end is a spot or you, names it ("0.64 mi · Ridge ladder stand → Gate 3 parking"). Switch to **Area** for acreage and perimeter. **Undo** removes the last point. **Save** keeps the shape as a named hunt area or route on the map.

### Tracks

- Tap **Track** to start or stop recording; long-press it for your saved tracks.
- **(Android app)** Records with the screen off and needs no signal. In the web app, recording stops when the screen locks.
- Each track shows its distance and duration, can be shown or hidden on the map, and can be exported as GPX.

### Wind, scent and hunt times

- **Hunt Wx:** National Weather Service hourly wind, legal shooting light, sunrise and sunset, moon phase and rise/set, solunar major and minor periods, and a 7-day hunt rating. Sun, moon and solunar times are calculated on the phone, so they work offline. They're a guide only: check your state's regulations for legal hours and seasons.
- **Scent cone:** a downwind cone drawn from your position (the wind button on the map) or from any spot. Its width follows the wind speed. The last forecast is kept, so the cone works offline.
- Set the legal-light offset and the cone length in *Settings*.

### Offline areas

- Tap **Offline**, frame an area and download basemap tiles plus all the parcel, public-land and elevation data inside it.
- Pause, resume, refresh or delete each area.
- While **Save land data while browsing** is on (*Settings*), land data for areas you look at online is kept too.

### Search

Search for parcel IDs, your spots, coordinates (decimal, DMS) and towns. A place or coordinate result drops a pin that shows the land there and can be saved as a spot. Town search needs a signal; everything else searches what's on the phone.

### Backup, restore and export

- **Back up my data** (*Settings*): one file with everything you made: spots and their photos, tracks, saved areas, landowner contacts, permission documents and settings. Send it anywhere from the share sheet. Add a password to encrypt it on the phone (AES-256, a `.chbk` file). A forgotten password can't be recovered.
- **Automatic backup (Android app only, not the web app):** choose one file once, on the phone or in any storage app that appears in the file picker (Proton Drive, Google Drive, Dropbox, Tresorit…), and the app keeps it up to date.
  - It only backs up after you change something, so it does no work otherwise.
  - It can be encrypted with a password. Only a key made from the password is kept on the phone, never the password itself.
  - Browsers don't let web apps save files on their own, so the web app can't do this.
- **Restore from a backup:** on any phone, Android app or web app. It merges with what's already there: matching items are replaced by the backup's copy, nothing else is deleted.
- **GPX export:** spots, tracks and saved areas for other map apps and GPS units.

### Settings

Appearance (system, light, dark), units (imperial or metric), coordinate format, legal shooting light offset, scent cone length, data sources, saving land data while browsing, clearing the browsing cache and deleting offline tiles. The *Legal* section has the disclaimer, the privacy statement and open-source licenses.

## Data sources (all public)

| Data | Source |
|---|---|
| Basemaps | USGS The National Map: Topo, Imagery (NAIP), Shaded Relief. Public domain, so offline caching is allowed. |
| Public land | USGS PAD-US 4.x (Fee Managers) |
| Terrain | USGS 3DEP elevation (≈30 m grid), stored with each offline area and for the stretch you navigate |
| Parcel lines | 27 states built in: AR, CO, CT, DE, FL, HI, ID, IN, MA, MD, ME, MN, MS, MT, NC, ND, NH, NJ, NY, OH, TN, TX, VA, VT, WA, WI, WV. See [docs/STATE_COVERAGE.md](docs/STATE_COVERAGE.md) for all 50 states |
| State hunting land | Tennessee TWRA wildlife management areas |
| Weather | National Weather Service, api.weather.gov (no key needed) |
| Place search | Nominatim; data © OpenStreetMap contributors (ODbL) |

Open-source license notices for every bundled library are in the app under *More → Open-source licenses* (generated at build time, plus `public/licenses-extra.txt` for native libraries and fonts).

**Other states:** many states have no statewide parcel layer, but most counties publish one. Go to *More → Data sources*,
paste the county's ArcGIS REST layer URL (`…/FeatureServer/0` or `…/MapServer/N`), and the app detects the acreage and
parcel-ID fields automatically. It keeps only lines, acres and parcel IDs from these layers too.

**Known data limits**
- **New Jersey: lines and acres only, not even parcel IDs.** New Jersey's Daniel's Law (P.L.2020, c.125) protects the home addresses of judges, prosecutors, law enforcement officers and their families, and a parcel ID can lead back to a home. To learn who owns a tract, ask the municipal tax assessor or the county tax board.
- Tennessee parcels link to the state's TPAD tax record. It opens in the browser; the TPAD site turns away automated requests, so the app never fetches it itself. Davidson, Shelby, Knox, Hamilton and a few other counties aren't in the statewide layer; add their county layers as custom sources.
- Texas disables `query` on its service, so Cheap Hunter uses `identify` instead. Parcel-ID search in Texas only covers areas you've downloaded or browsed.
- Boundaries are assessor-grade, not surveys.

## Privacy

Cheap Hunter has no accounts, analytics or server. Everything you save stays on your phone. To work, it asks public services for data: USGS (map tiles, elevation), Esri ArcGIS Online (PAD-US public land), state and county GIS servers, some hosted by Esri ArcGIS Online, state universities or state contractors (property lines and state public land for the area on screen), the National Weather Service (forecast for your location), OpenStreetMap Nominatim (place searches), Google (only to resolve a maps.app.goo.gl short link you share or open with the app) and GitHub (the web app). Official record sites open in your browser only when you tap them. Android doesn't back up Cheap Hunter's data to the cloud or copy it to a new phone; use *Settings → Back up my data* instead, or turn on automatic backup (Android), which writes to one file you choose; if that's in a storage app, that app uploads it under its own terms. Sharing a spot sends only what you check, through your phone's share sheet, and photos go without their hidden GPS and camera data.

The app never keeps or shows owner information from land records (Texas's service sends whole records, and everything but the parcel ID, county and acres is discarded before storage): from parcel data it keeps only lines, acres, parcel ID, county and the source's record link (in New Jersey, lines and acres only). Owner details stay on the government's own site, so if a county record is about you, ask that county. What you add yourself in the permission tracker (a landowner's name, phone number, notes, signed permission documents) stays on your phone, is never sent anywhere by the app (unless you share it or save a backup), and is yours to keep or delete. Data from older versions that showed owner information is erased on start-up and after restoring a backup.

Privacy questions: **cheaphunter.0l42v@simplelogin.com**.

## Tests

```bash
npm test             # unit + component tests (Vitest, Vue Test Utils, real SQL on node:sqlite)
npm run test:live    # contract tests against the real government services (needs network)
npm run typecheck
npm run check-sources -- tx   # print a live sample record from one (or every) data source
```

Tests live in `tests/` and cover geo math, every data source's normalization, ArcGIS paging and identify fallback, sync logic, offline tiles, weather, solunar, settings, track recording, icon names, the disclaimer gate and the map cards.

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

Every push to `master` runs the tests, then builds a signed Android APK and publishes it as a new **GitHub Release** (`v1.2.<build number>`). Just push; there's nothing to tag or bump. Pull requests build the APK as an artifact without releasing. Work on a branch off `master` and open a PR to get a build without a release. There is no native iOS app: iPhone and iPad users install the web app, which `web.yml` deploys to GitHub Pages.

- The version is set automatically per build (`1.2.<run number>`). `android/app/build.gradle` derives Android's `versionCode` from it, so every release installs as an update.
- Release APKs are signed with one key, stored outside the repo in `~/.config/cheaphunter-release/` and in the repo's Actions secrets (`scripts/release/set-github-secrets.sh`). **Back that folder up.** If the key is lost, installed copies can't be updated; users would have to uninstall and lose their data.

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
  ParcelPage.vue    parcel details, official record link, contact tracker
  DownloadsPage.vue offline areas
  ConditionsPage.vue wind, sun/moon, solunar
  Search, Waypoints (Spots), Waypoint (Spot), Tracks, Contacts, Sources, Layers, More, Disclaimer pages
src/components/     map cards, disclaimer gate, permission docs, ui/ building blocks
src/map/            MapLibre layers and markers
src/lib/
  sources.ts        government data source registry + field mapping
  govLinks.ts       official government record link for each parcel
  landData.ts       ArcGIS query/identify, normalization, SQLite storage
  basemaps.ts       USGS basemaps, style, tile downloader, offline tile protocol
  elevation.ts      3DEP elevation grids, profiles, terrain-aware ETA
  regions.ts        offline-area download orchestration
  weather.ts        NWS forecast + offline cache
  solunar.ts        sun/moon/solunar math
  tracking.ts       background GPS track recording
  markups.ts        waypoints ("spots" in the app), shapes, landowner contacts, GPX export
  spotShare.ts      what a shared spot contains; photos re-saved without hidden data
  backup.ts         back up / restore user data (one .zip, merged on restore)
  autoBackup.ts     Android automatic backup to a user-chosen file, only after changes
  platform/         thin wrappers over the Capacitor plugins (SQLite, files, HTTP, GPS, share)
android/            the Capacitor Android project (committed; app id com.cheaphunter.app)
docs/install/       screenshots for the install guide
docs/screenshots/   app screenshots for this README
```

## Not yet done / next steps

- Downloads run in the WebView. If the OS suspends the app mid-download, resume it from *Offline Areas*.
- State hunting-unit (GMU) boundaries vary by state and aren't wired in yet. They could be added as more `public`-kind sources.
- No accounts or cloud sync. All data lives on the device; keep a copy with a backup (automatic in the Android app).

## License

Copyright (C) 2026 ilikehamradio

Cheap Hunter is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. It is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See [LICENSE](LICENSE) for the full text.

Map tiles, parcel lines, public-land boundaries and weather come from the government services listed above under their own terms. They're fetched by the app at runtime and aren't part of this repository or covered by this license. Linked government record sites have their own terms. None of this data is guaranteed to be accurate; property lines are approximate and not a legal survey.
