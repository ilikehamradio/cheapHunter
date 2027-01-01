# Cheap Hunter

An offline hunting map built on **free public government data**:
property lines, public land, topo/satellite basemaps, wind and sun/moon times. Everything you download stays on
the phone and works with no cell signal.

<a href="https://apps.obtainium.imranr.dev/redirect?r=obtainium://add/https://github.com/ilikehamradio/cheapHunter"><img src="docs/install/get-it-on-obtainium.png" height="60" alt="Get it on Obtainium"></a>

**On Android**, with [Obtainium](https://github.com/ImranR98/Obtainium/releases/latest) already on your phone, tap the
button, then **Install**. New to Obtainium, or on an iPhone? See [Install](#install).

For private land the app keeps **lines only**: no owner names, addresses or values are stored or shown anywhere.
To find out who owns a tract, each parcel has an **official record** button that opens the county's or state's own
website in your browser.

> **How do I…?** Search the **[How-to guide](https://ilikehamradio.github.io/cheapHunter/guide/)**: type what you're
> trying to do ("share a spot", "gps is wrong", "download maps") and it takes you straight to the steps, with a
> picture of each screen. In the app, it's **More → How to…** (or the **?** at the top of More), and works
> with no signal. The same how-tos are in one page in the **[user guide](docs/user-guide.md)**, and the
> safety notes are in **[Disclaimers and safety notes](docs/disclaimers.md)**.

> **Disclaimer: provided as-is, with no warranty, no guarantee of accuracy whatsoever, and no liability.** Property lines, parcel records, public-land boundaries, maps, GPS, compass, navigation, weather and sun/moon times come from third-party and government sources the authors don't control or check, and **any of it may be out of date, incomplete or wrong**. Property lines are approximate and **not a legal survey**. The official-record buttons only open **official county or state record sites** (some run by their vendors) that the authors don't run and aren't affiliated with. Cheap Hunter is an independent project, not affiliated with or endorsed by USGS, the National Weather Service, OpenStreetMap, any state wildlife or GIS agency, county, or the sites it links to. This app does **not** give you permission to enter or hunt any land and is not legal advice; always get landowner permission, confirm boundaries on the ground, and follow all trespass, hunting and privacy laws. Use it entirely at your own risk; you assume all risk and are solely responsible for what you do with it. To the fullest extent permitted by law, the authors, contributors and distributors are not liable for any damages, injury, trespass, citation or other loss arising from its use. See [LICENSE](LICENSE) (GPL-3.0: "THERE IS NO WARRANTY FOR THE PROGRAM") and the full disclaimer shown in the app on first launch.

## Screenshots

<sub>Demo data on public land: Catoosa WMA, Tennessee (current map and hunting-light controls, captured without map tiles) and Gila National Forest, New Mexico (earlier screenshots). Spots, tracks, areas and wind are made up. Some examples still show the previous layout.</sub>

<table>
<tr><td align="center" valign="top"><img src="docs/images/map-overview.webp" width="160" alt="Current map controls with GPS bars and hunting light, offline demo"><br><sub>Current map controls (offline demo)</sub></td><td align="center" valign="top"><img src="docs/screenshots/public-land.png" width="160" alt="Tap public land for who manages it"><br><sub>Tap public land for who manages it</sub></td><td align="center" valign="top"><img src="docs/screenshots/public-land-details.png" width="160" alt="Public land details: manager, access, type of land and size"><br><sub>Public land details: manager, access, type of land and size</sub></td><td align="center" valign="top"><img src="docs/screenshots/navigation.png" width="160" alt="Navigate to a spot, with terrain profile"><br><sub>Navigate to a spot, with terrain profile</sub></td></tr>
<tr><td align="center" valign="top"><img src="docs/screenshots/measure.png" width="160" alt="Measure distance"><br><sub>Measure distance</sub></td><td align="center" valign="top"><img src="docs/screenshots/scent-cone.png" width="160" alt="Wind scent cone"><br><sub>Wind scent cone</sub></td><td align="center" valign="top"><img src="docs/screenshots/waypoint.png" width="160" alt="Spot editor"><br><sub>Spot editor</sub></td><td align="center" valign="top"><img src="docs/screenshots/waypoints.png" width="160" alt="Spots list"><br><sub>Spots list</sub></td></tr>
<tr><td align="center" valign="top"><img src="docs/images/map-hunting-light.webp" width="160" alt="Hunting light estimates with sunrise, sunset and countdown"><br><sub>Hunting light on the map</sub></td><td align="center" valign="top"><img src="docs/screenshots/hunt-wx.png" width="160" alt="Weather: wind, legal light, solunar"><br><sub>Weather: wind, legal light, solunar</sub></td><td align="center" valign="top"><img src="docs/screenshots/layers.png" width="160" alt="Map layers"><br><sub>Map layers</sub></td><td align="center" valign="top"><img src="docs/screenshots/satellite-dark.png" width="160" alt="Satellite basemap, dark mode"><br><sub>Satellite basemap, dark mode</sub></td></tr>
<tr><td align="center" valign="top"><img src="docs/images/forecast.webp" width="160" alt="Trail-cam forecast: when deer are moving"><br><sub>Trail-cam forecast: when deer are moving</sub></td><td align="center" valign="top"><img src="docs/images/forecast-gallery.webp" width="160" alt="Gallery: every trail-camera photo by date"><br><sub>Gallery: every trail-camera photo by date</sub></td><td align="center" valign="top"><img src="docs/images/forecast-share-privileged.webp" width="160" alt="A Privileged key for the property owner"><br><sub>A Privileged key for the property owner</sub></td><td align="center" valign="top"><img src="docs/images/forecast-upload.webp" width="160" alt="Upload photos to your own server"><br><sub>Upload photos to your own server</sub></td></tr>
</table>

<sub>The trail-camera photos are by the project author ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)).</sub>

## Install

Cheap Hunter isn't in the Play Store or App Store. There are two ways to get it:

- **The web app**: open a link, add it to your home screen, done. Works on **any phone**, nothing to install.
- **The full app (Android only)**: installed from this page's [Releases](https://github.com/ilikehamradio/cheapHunter/releases),
  kept up to date by a free helper app. Adds track recording with the screen off, and
  sharing photos and places to Cheap Hunter from other apps.

On iPhone and iPad, use the web app. (Had the old sideloaded iPhone app? It no longer gets updates: back up in it, delete it, add the web app and restore there.)

| Phone | How | What you need |
|---|---|---|
| **Any** (iPhone, iPad or Android) | [Web app](#web-app-any-phone) | Just the phone. About 1 minute. |
| **Android** 8.0+ | Full app, with [Obtainium](https://github.com/ImranR98/Obtainium) | Just the phone. About 5 minutes. |

Your maps, spots, tracks and permission slips stay on the phone and carry over through every update.
To move to a new phone (Android app ↔ iPhone web app works too), use *More → Back up my data* on the old one and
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
   Tap **My location** once to allow the **compass** (Motion & Orientation) too.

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

Always open it from the home-screen icon rather than the browser: that gives it the full screen and keeps
its data together.

It updates itself whenever it's opened with signal and works offline after that: map, property lines,
public land, spots, offline areas, a map that turns with you, Weather. Compared with the full app:

- **Track recording stops when the screen locks** or you switch apps (browsers don't get GPS in the background).
- It can't appear in the phone's share sheet / "open with" lists.
- Everything is stored in the browser's storage for the web app. Very large offline downloads use a lot of
  memory on older phones: download the areas you hunt rather than whole counties, and use
  *More → Back up my data* now and then. A spot, area, track or contact you save is in that storage before the
  app shows it as saved, so reloading or closing the page right after doesn't lose it.
- No automatic backup: browsers don't let web apps save files on their own (iPhone or Android), so it's in the Android app only.
- No trail-camera photos from your forecast server: the Season log lists the visits as text, and the Gallery isn't shown. Photos show in the Android app only. On an iPhone, open your server's own web page in Safari to see them.
- The web app and the full app keep **separate** data. To switch, back up in one and restore in the other.
- iPhone, if location stops working: *Settings → Privacy & Security → Location Services → Safari Websites →
  While Using the App*.

### Android (Obtainium)

**1. Install Obtainium.** On your phone, open the
[Obtainium releases page](https://github.com/ImranR98/Obtainium/releases/latest), download
`app-arm64-v8a-release.apk` (nearly every modern phone; if it won't install, use `app-armeabi-v7a-release.apk`)
and open it. Android asks you to allow your browser to install apps: tap **Settings**, turn on
**Allow from this source**, go back and tap **Install**. Open Obtainium; allow notifications so it can tell you about updates.

**2. Add Cheap Hunter.** On your phone, tap this button:

<a href="https://apps.obtainium.imranr.dev/redirect?r=obtainium://add/https://github.com/ilikehamradio/cheapHunter"><img src="docs/install/get-it-on-obtainium.png" height="50" alt="Get it on Obtainium"></a>

It opens Obtainium with Cheap Hunter filled in (by way of Obtainium's own website, which has ads and visit counts).
Rather not, or nothing happened? In Obtainium, tap **+ Add**. In **App source URL** enter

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
> first (*More → Back up my data*; on older versions, export GPX), uninstall it, install from Obtainium,
> then *Restore from a backup*.

## Features

For step-by-step instructions with pictures, search the [How-to guide](https://ilikehamradio.github.io/cheapHunter/guide/) or read the [user guide](docs/user-guide.md).

Everything below works offline unless it says otherwise. A few things only work in the full Android app; they're marked **(Android app)**.

### The map

- **Basemaps:** USGS Topo, Satellite (NAIP imagery) and Shaded Relief. Switch them under *Map layers*.
- **Layers:** turn private parcels, public land, acreage labels, spots, tracks, saved areas and permission-status coloring on or off. Set private-parcel shading anywhere from "lines only" to solid. A legend explains the public-land colors.
- **Your location:** the **My location** button centers the map on you and follows you as you move (tapping it again just centers again). Panning the map, or picking a spot, stops following; closing a spot leaves the map where it is. A new install starts north up. The **compass** under the round buttons is labeled with how the map points: tap **North up** to switch to **Turns with me** (while following you, the map turns with the way you face), and tap again for north up. The choice is remembered. If you twist the map by hand, the compass says **Set north up**: tap it to straighten the map.
- **Map controls:** full-width search at the top; below it, a fixed right-hand stack of coordinates, estimated hunting light, My location and secondary tools. On short screens or when a card is open, the secondary tools move to the hamburger **Map tools** menu.
- **Coordinates and GPS:** the pill shows **You** while following, otherwise **Map center (+)**. Share opens the share menu. Five embedded bars estimate GPS quality from accuracy and fix age, not satellite count; green is good (within 10 m), yellow fair (within 30 m), red poor, crossed-out when no usable fix or location is off. Tap the bars for live accuracy, altitude, speed, heading and the last five minutes of fixes when available. The blue circle is the reported accuracy radius. Tracks still shows a text GPS pill.
- **Hunting light:** the map control gives the next estimated opening or closing time and countdown; tap it for sunrise, sunset, today's opening and closing, location and configured offset. It works offline with a location and uses device time; always verify local hunting rules.
- **Coordinate formats:** decimal degrees, degrees-minutes-seconds or MGRS. Pick one in *More → Units & display*, or cycle from the coordinate pill.

### Land

- **Property lines (tax parcels):** lines, acreage, parcel ID and county. No owner information from land records is kept or shown. A parcel is labeled **Tax parcel**, or **Public land** (with the area and its manager) only when the public-land maps cover it; check the boundary and your state's regulations either way. Tap a parcel, then **Who owns this?** to open the county's or state's own record site in your browser.
- **Public land:** USGS PAD-US federal, state, local and NGO land, colored by agency (BLM, USFS, NPS, FWS, state, trust…), with who manages it and whether it's open to the public. Closed-access land gets a dashed outline. Tennessee also shows TWRA wildlife management areas.
- **Permission tracker:** on any parcel, track where you stand with the landowner (not contacted, letter sent, called, waiting, granted, denied). You can add a name, phone, email and notes that you type yourself; a note at the boxes says they're saved only on the phone and in your backups (and, on New Jersey parcels, that some people's details are protected by Daniel's Law). Parcels can be colored on the map by status, and *More → Landowner contacts* lists them all.
- **Written permission:** keep signed permission slips with the parcel, as photos (camera or library) or PDFs. View them in the field, or share one if a warden asks. Each has a visible trash can (it goes at once, with Undo for a few seconds).
- **Your county's data:** where a state has no statewide parcel layer, add your county's layer under *More → Data sources* (see [Data sources](#data-sources-all-public)).

### Spots

Spots are your marked places: stands, blinds, cameras, scrapes, rubs, bedding, food, water, sightings, harvests, parking, gates and more (20 types, each with its own icon).

- **Make one:**
  - Long-press the map.
  - Tap **Mark spot** (the marker-plus button). While the map follows you, the spot goes where you stand; otherwise it asks *Where should the spot go?*: **Where I'm standing** (with how close the GPS is) or **At the + on the map** (move the map so the + is on the place), and reminds you that a long-press works too.
  - Tap *Add spot* on the Spots screen: the new spot starts where you are (or at the map center with no GPS fix), and you can type or paste coordinates under *Location*. Pasting "40.07, -89.26" into either box fills both.
  - Tap *Mark spot* on a search result or on a location someone sent you.
- **What a spot holds:** name, type, notes, as many photos as you like (camera or library; tap one to see it full size) and its coordinates, which you can edit.
- **Harvest and Sighting spots** also take the game and, optionally, its kind: deer (buck, doe, fawn), turkey (gobbler, jake, hen), hog, elk, moose, bear, coyote, waterfowl, upland birds, small game, or type in any other. A harvest also has the date and time it was taken (a new harvest starts at "now"; change it with your phone's date and time picker; a harvest saved before this field existed shows "Not set" until you pick a time or tap "Use date marked") and can note the weapon (or type one in), the weight (lb or kg; starts in the unit your settings use) and, for a buck or a bull, the antler points. All of it is optional, and a spot changed to another type drops these when you save it. This is your own log, not a harvest report: check in or tag your harvest as your state requires.
- **Facing and field of view** (optional, every spot type, not set until you set it): which way it faces and how wide it sees. *Which way does it face?* offers eight big word buttons laid out like a compass (North, Northeast, …) and *Point my phone that way*, which reads the phone's compass live until *Use this*; a line says the pick in words (*Faces Northwest*); *Clear* sets it back to not set. *Exact degrees and view width* opens the degrees (from true north, map north, 0 to 359: a slider and a box that follow each other) and, once it faces a way, a second slider and box for the field of view (1 to 360°; until you change it: 50° for a trail camera, a typical lens, 100° for a stand or blind, 60° for anything else; *Reset* goes back to that). A small map zoomed in on the spot draws the cone as you go. On the main map the spot shows that cone (its angle is the field of view; about 30 m long for a camera, 100 m for a stand or blind, 60 m otherwise, at map scale) with a line up the middle along the way it faces. A compass shows magnetic north, which can be several degrees off map north. Both are in backups; spots from older backups have none.
- **Selected spot:** Tap a spot to select it: only its view cone shows, plus a card with Edit, Move, Navigate, Share (which includes the coordinates), Measure, a red Delete and ✕. *Edit* opens an edit of its name, facing and field of view right on the card, with its label and cone on the map following live, and *All details* for the spot's page (type, notes, photos); *Save* changes the spot on this phone only (a spot linked to a forecast camera is sent to the server from the spot's page, and renaming it never renames the server's camera). *Delete* takes the spot off at once and offers *Undo* at the bottom for a few seconds, the same as Delete in the Spots list and on the spot's page.
- **Land card:** Tap land (a tax parcel or public land) for its card: what it is (parcel ID, acres and county, or the public land's name, manager and access; never an owner), with *Navigate* (to the tapped point), *Mark spot* (a new spot at the tapped point), *Measure* (from the tapped point), *Save offline* (the offline-area picker framed on the whole piece) and *Details*.
- **Move a spot:** *Move* on the selected spot's card (or in its *Edit*) shows a crosshair on the spot and a yellow knob on a stem; drag the knob and the spot follows (the map holds still, and scrolls when you hold the knob or spot near an edge), with the distance moved, then *Save* (or *Cancel* to put it back). **Move to my current position** uses the GPS fix without changing the zoom. The spot page's small map has the same *Move*, with + and − to zoom in for fine steps; its Latitude and Longitude follow, and the page's *Save* keeps it. A spot linked to a forecast camera is moved on this phone only.
- **Stacked spots:** Spots whose markers overlap on screen (two cameras and a feeder a few meters apart) show as one badge with a count ("3 spots"); tap it for *Which spot?*, or zoom in to split them. Where labels would overlap, the older spot's label stays under its marker and the others move beside or above theirs, then try a short form in smaller type ("Feeder came…"; the full name shows on tap), hiding only when even that has no room: never cut off at the screen's edge or covered by the search bar, pills, map buttons or card; the markers and view cones stay. Hunt area and public land names go on the part of the area left clear on screen, off the spots, buttons and edges. A badge or spot right under the selected one moves just aside, never under its card or the map buttons, and the map-center **+** (a dark cross in a white outline) is drawn over every marker, label and cone, so it always shows.
- **Small phones:** on short screens or when a card takes up space, the secondary map buttons go into the hamburger **Map tools** menu. Coordinates, hunting light and My location remain accessible. Long cards scroll above the toolbar.
- **Link to a forecast camera** (optional, Trail Camera spots, only with a CheapHunter Forecast server paired): pick one of the server's cameras (only those your key can see). The spot then shows how often each animal came to that camera lately, morning and evening (an older server: its next best sit), its visits for the last 14 days, counted as the Season log counts them (keys with Activity), and its recent photos (Android app only, keys allowed photos), with *Open in Forecast* and *Season log* for that camera. A camera the server no longer has, or your key can no longer see, says "No longer on your server", with *Unlink*. With the admin access key, a camera spot within about 50 m of one camera on the server offers to link to it, cameras with a location and no spot are listed on the Spots screen to add one, and *Save to the server* (or *Use the server's copy*) copies the location, facing and field of view one way (the field of view only on servers that keep it), after a confirm that says which copy wins; nothing is copied on its own. On servers that work out which cameras watch the same spot, the admin also sees and sets *Same spot as* (from the map, no other camera, or another camera: their sightings count as one visit) and *Sees up to* (how far the camera sees), one tap to open and one to pick. The link stays on the phone: it's never in a shared spot. The counts are a guide, not a promise, and the visits carry the same state-law notice as the Season log.
- **On a spot's screen:**
  - Navigate to it.
  - See how far it is and which way from you.
  - Show it on the map.
  - Draw the scent cone from it.
  - **Copy coordinates** to the clipboard (in your chosen format).
  - **Share** it.
- **Spots list:** search (name, notes, game, type) and filter by type. Each row shows the type (with the game on harvests and sightings and the date taken on harvests, e.g. "Harvest · Deer · Buck · Nov 14, 2026"), distance and direction from you (from the map center when there's no GPS fix, and the list says so), the date (the date marked, when no date taken is shown), and how many photos it has, with a **Map** button to show it on the map and a **More** menu to share, edit or delete it.

### Sharing locations

- **Share a spot:** tap More then Share on the Spots list, or Share on a spot's screen. A checklist shows what the spot has: name, type, game, coordinates with a map link, notes, date marked, and photos. A harvest's date and time taken, weapon, weight and antler points are listed too but left unchecked: they only go out if you check them. Uncheck anything you don't want to send, then pick an app from your phone's share sheet (texts, email, Signal…). Photos are re-saved first, so their hidden data (GPS position, camera model, times) doesn't go with them. Some states restrict sharing game locations or trail-camera images during the season; check yours.
- **Share where you are:** tap **Share** on the coordinate pill. It's captioned **You** while the map follows you, and **Map center (+)** otherwise (a small **+** marks the center on the map). With a GPS fix the menu uses your own position:
  - *Take a photo with my position* stamps the coordinates and time onto the picture, so they arrive even through apps that drop the message text.
  - *Add my position to a saved photo* does the same with a photo you already have.
  - *Share my position* sends it as text with a Google Maps link, and *Copy my position* puts it on the clipboard.
  - *Share / Copy the map center* sends the place under the **+** instead. With no fix yet, only the map center is offered, and the menu says so.
- **Share a parcel's location:** from a parcel's details. It sends the location only, never owner information.
- **Open a location someone sent you (Android app):** Cheap Hunter shows up for geo: links, Google, Apple and OpenStreetMap map links, and coordinates in a text message (decimal, N/W style, DMS or MGRS). Use *Share* or *Open with*, and *Add a spot* opens with the coordinates (and the name, when the share has one) filled in; nothing is saved until you tap *Save*. *See it on the map first* shows it with a pin and the land there. Or select the text and pick *Cheap Hunter map* to go straight to the map. Google short links (maps.app.goo.gl) need a signal to look up where they point.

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
- **Tap From a spot** to pick *My location* or one of your spots from a list, nearest first.

Mix them freely, e.g. stand → truck, or your location → a scrape. The readout shows the total distance and, when an end is a spot or you, names it ("0.64 mi · Ridge ladder stand → Gate 3 parking"). Switch to **Area** for acreage and perimeter. **Undo** removes the last point. **Save** keeps the shape as a named hunt area or route on the map.

### Tracks

- Tap **Record** (the red dot) to start recording: the first time it asks **Start recording your walk?** (Start, Cancel, and **Don't ask again**, which you can turn back on under *More → Units & display*). Tap **Stop** to end it (it asks first, then a **Track saved** note shows its length with **View**, just above the toolbar; stopped before anything was recorded, it says **Nothing recorded — track not saved** and keeps nothing). Your saved tracks are under *More → Tracks*, or tap the red **Recording track** label while recording.
- **(Android app)** Records with the screen off and needs no signal. In the web app, recording stops when the screen goes off, and the app says so: keep the screen on and the page open.
- Each track shows its distance and duration and an **On map** switch. Its **More** menu can rename it, point the way back to where it started, share it as a GPX file or delete it. Saved areas and lines have the same **More** menu (rename, share, delete).

### Wind, scent and hunt times

- **Weather:** National Weather Service hourly wind, legal shooting light, sunrise and sunset, moon phase and rise/set, solunar major and minor periods, and a 7-day hunt rating. Sun, moon and solunar times are calculated on the phone, so they work offline; the last weather forecast is kept too and shows, with when it was saved, when you have no signal. They're a guide only: check your state's regulations for legal hours and seasons.
- **Scent cone:** a downwind cone drawn from your position (the wind button on the map), from the spot picked on the map, or from any spot. The wind label says where it starts ("From: you", "From: Ridge stand", or "From: map center" with no GPS fix), and the map moves so the whole cone shows, clear of the buttons and the card; tap the label to bring it back into view. Its width follows the wind speed. The last forecast is kept, so the cone works offline.
- Set the legal-light offset and the cone length in *More → Units & display*.

### Forecast (optional, your own server)

To set up your own forecast server, see the [CheapHunter Forecast setup guide](https://github.com/ilikehamradio/CheapHunterForecast/blob/master/docs/setup-guide.md) on GitHub (the app links to it from *More → Forecast* too).

If you run a CheapHunter Forecast server for your trail cameras, connect it under **Forecast** on the map toolbar (or *More → Forecast*). It asks one question, *How do you want to connect?*, with three big choices, in the same words as the server's own steps: *Scan the code* (the code on your server's *Connect your phone* page, or a photo of it; nothing extra to install), *Someone sent me a key* (paste the whole message: a buddy's share key, or the message your server copies for your own phone) and *Type the address* (the address and access key, or a one-time pairing code from the server's *Add another device*, which gives a tablet or second phone its own key, never the admin key). Each opens one short step, with *Other ways to connect* to go back. A new server first shows a one-time setup link (in its log and from the installer): scan or paste it there and the app opens it in your browser (https links only; it never fetches it or sends a key to it), then scan the code the setup page shows at the end. The app then shows, the same as the server's own web page, *When deer are moving* (how often the animal you pick came lately, morning and evening, such as "7 of 18 mornings"), *Deer times, last 14 days* (a chart of every visit, for keys that may see the Season log), *Next 7 days* (each day's weather, wind and shooting light, *By day* or *Best first*, a rough guess; tap a day for deer by hour and its weather by hour) and the server's notes; an older server shows its best 2-hour sits and an hour-by-hour grid instead. One *Cameras* picker at the top is for the whole forecast: everything, one property, one camera, or *Pick cameras…* to check any mix (with more than two cameras). *Animal* next to it picks the animal. Each shows only when there's a choice. The last forecast for each property and camera you look at is kept on the phone, so it still shows (with when it was saved) when you are out of signal or the server is down; it tries again by itself when the connection is back, or pull down to refresh. A key the server no longer accepts deletes that saved copy. It's a guide from your own cameras' photos, not a promise.

- **Menu (☰)** at the top right of the forecast: *Season log*, *Gallery*, *I was at a camera*, *Upload photos* and *Server*, each only for a key that may use it (*Server* always). It closes on a choice, a tap outside or Back. Where the title bar has room (a computer), they are labeled buttons across the top instead; the ones that don't fit stay in the menu.
- **Server** (in the forecast's menu): the connection (server, key, and whether it's *Secure*, *Home network only* or *Not secure*), *Test the connection*, *Turn off home-network mode* and *Disconnect from this server* (which also removes a pairing-code device's own key from the server), then *Connect to another server*, and, with the admin access key, the server's status (photos up to, forecast built, photo queue, cameras, anything that needs a look) and its tools: *Share with someone*, *Upload photos*, *Photos & storage*, *Server settings*, *Server settings in a browser* and *Check for new versions*. When the server moves to a better animal model (BioCLIP 2), **Animal model** there shows it checking unsure photos again: how far it is, about how long is left, **Pause** and **Resume**, the server's notice (closed with its ✕), and **Undo** for the last check once it's done (the owner's own fixes stay); servers without it show nothing. A dot on the menu means something there needs a look (a new version, photos waiting for a camera, or no location set). For live job progress, elapsed times, processing rates, library totals and recent job outcomes on current servers, open *Server settings → Status*.
- **Admin access key:** also *I was at a camera* in the forecast's menu (a feed refill or check, which the forecast uses; on a server new enough, also *Found it stopped*, *Got it running again*, *Moved or re-aimed it*, *Put up a camera*, and *Took the camera down*, which needs the camera picked and ends the forecast's wait for that camera's card: an older server's hint about it shows under its best sits with *Log it*), plus the Server screen's status and tools above. When a camera's newer photos aren't on the server yet (a card not pulled), a server new enough to say so shows *Forecast checked through* (the day) under *Photos up to* in Status, and an older server's sentence about it is a small line under its best sits. If the server can't be used, that screen says why, once: *Not connected* when this device was removed or its key changed (with the ways to pair again right under it), or *Can't reach your server right now* with a tap to try again (share keys too).
- **Cameras and accuracy** (admin access key only, on a server new enough; in the forecast's menu): when each camera ran and which hours aren't known, its last photo, what you logged about it (and *Delete*), the feeder's changes, and how good the forecast has been: against plain guesses, what it said against what happened, and the forecasts it really gave. The forecast itself has *Chance for a day*: the chance of at least one visit during shooting light or over a full 24-hour day (including nighttime), with its likely range and historical observations. Neither is an hourly chance.
- **Hour by hour** (on a server new enough): on the forecast, for the animal picked and the day opened, the likely range for each hour with the estimate in it, beside how often that hour usually has one, with how sure it is and whether it's the forecast model or simply your history.
- **Activity charts** (admin access key only, on a server new enough; in the forecast's menu): for an animal, a property and a camera (or cameras watching the same spot), how often each hour of the day had one, a square for every hour of every week, blue to red for lower to higher sighting frequency, week by week and day by day, with the changes at the cameras marked, and a table of each camera. Hours no camera watched are hatched, never counted as none. Every chart has its numbers as a table.
- **Share with someone** (admin access key only; the forecast's Server screen): make a read-only key for a hunting buddy, in the same words as the server's web page. Type *Buddy's name*, tap what they can see as big rows (*Best times to hunt* on by default; *Which days animals came* off by default, and turning it on shows the state-law notice and asks first; *Trail-camera photos* off, and checking it checks *Which days animals came* too: the first time on a server, the server's short note about state laws shows on the form, word for word, with its box *I understand: sharing is my choice and my responsibility.* and the details under *More about this*, and the server keeps that acceptance once, so after it photos are a plain checkbox; with an older server, photos are turned on only on its web page, which the app offers to open), pick *Which places?* (all my places, one property, or *Pick cameras…* for chosen properties and cameras), then tap *Make a key to send*. The key is shown once: a QR code to scan, *Copy* (only the key's JSON, with no instructions around it), or *Share* (the key with how to use it) through your phone's share sheet (you pick the app; nothing is sent by itself). The app doesn't keep it, and the server keeps only a hash. The list shows each key with when it was made and last used; tap one to change what it can see, make a new key for a lost one (same name and access; the old one stops working at once), or revoke it (it stops working right away and stays listed, grayed, to restore or delete; older servers delete it). The person you share with taps *Someone sent me a key* and pastes the whole message (or just the JSON), or scans the QR code.
- **Privileged share key** (newer servers; on the same form, *What kind of key?*): for the owner of the property you hunt, one step below the admin key. It can look at whatever you leave checked on a list (the forecast, the season log, its photos, the Gallery, saving and sharing photos, patterns, camera places; photos with people or vehicles start off), for the property you pick, and never changes anything or opens settings. The server's own short note is accepted once before it shows photos or sightings. *Who are they? (optional)* on any key is a label only you see. The person sees the state-law and personal-use notice with the photos, and *Where the cameras are* on the Server screen if you left that on. They have [a short guide of their own](docs/howto/look-at-your-property-with-a-key.md).
- **Read-only share key:** the forecast, limited to the properties and cameras the server's owner chose. The server decides which kind a key is (`/api/v1/whoami`) and refuses anything else.
- **Season log** (the admin access key, and share keys the owner gave the Activity scope): **Photos by day**, one month at a time, the way the server's web page shows them. It opens on **Last 14 days** (below); **Calendar** shows this month (marked *This month*), with month and year pickers, ‹ and › and *Back to this month*; months with no photos say "(none)", and nothing after this month or before the first photo can be picked. A **Cameras** picker (shown with two cameras or more) starts on *All cameras* (*All properties* with more than one) and is the same choice as the forecast's: one property, one camera, or, with more than two, *Pick cameras…* to check any mix. The calendar has a square per day colored by its visits (red = busiest), today's date in a dark circle, and stripes where no photos came in for 3 days or more; the key is one line for the colors and one for the gray days. A small walking figure marks a day when someone was at a camera (the owner's own log only). *Animals spotted:* sits between the month and the calendar: **All** (picked at first), then **Deer (All)** for combined deer visits counted once and one button per animal with its visits that month, most first (two rows at most, the rest under *More*). Picking one makes everything below count that animal only: each day's number and color, the color key, the month's line ("23 doe visits on 11 of the 24 days a camera was on in December 2026") and the day's cards. A day a camera was on without it shows a quiet 0, and the pick stays through other days, months and ranges. "Tap a day to see its photos": it opens on today, or the latest day with visits that month, and says which. The day panel reads "Photos from Sat, Nov 14". Under it are that day's facts: how long the cameras likely ran, the weather, sunrise and sunset, the moon, when someone was at a camera, and the visits by hour with shooting light (approximate) and the feeder's drops below; what the server doesn't know is left out. An empty day reads "No animal photos found for …" (never that a camera was off); an empty month offers the nearest months with photos. A day without the picked animal says so ("No doe on this day") and offers *All animals*. Under All, the heading adds up the day, such as "3 deer visits · 1 other animal visit". All and the calendar count a day the same way: a buck and a doe that came to the same camera together are one visit and one card, *Buck + Doe*, with that visit's best photo, while Buck and Doe still count it under each kind. Each visit is a card with its time, camera and "· 7 raccoons at once" when several came together, and a badge in the web page's words: "Very likely buck" (90%+), "Probably buck" (60%+), "Maybe buck", or "Checked by you" for a label the owner confirmed (the percent is in the screen-reader label, never the badge's text). With the admin access key, and with a share key only when the server's owner turned on its opt-in *photos* access (after the owner accepted the server's short photos note once), each card shows the visit's best photo; tap it for the full photo (pinch or double-tap to zoom). A visit with more than one photo says how many (*5 photos*); opened, it starts on the best one, and swiping, ‹ and › or a strip of small pictures go through all of that visit's photos in time order ("Photo 2 of 5", each with its own time and what the server took it for), while *‹ Visit 3 of 24 ›* goes to the next card. A key's count holds only photos it may open. The server decides which photos a key gets: never ones where it spotted a person or a vehicle (unless the owner turned those on for a Privileged key), and with the hidden details (GPS, camera make) removed. A key without photos sees the visits as text, with "Photos aren't shared with this key." Photos are fetched with the key in a header (never in a web address), only while the screen is open, a few at a time as you scroll, 24 cards at a time on a busy day, and kept in memory only: nothing is saved on the phone, and there's no save or share button. Share keys with photos see the server's notice every time: photos are for personal viewing, some states restrict using or sharing trail-camera photos for hunting, and they're responsible for following their state's laws. Offline it says the season log and its photos need a connection; the saved forecast still shows. The Season log always opens on **Last 14 days** (it replaced the old Recent activity screen), with **Last 7 days**, **Last 30 days**, **Whole season** (from July 1, or the first photo if that's later, to today; an older server starts at the first photo), **Custom** (*From* and *To*, back to the first photo, applied as soon as you pick) and **Calendar** one tap away next to it. A range lists the animals spotted in it, counted in visits the same way as the calendar, then those visits newest first under each day's name, as the same cards (photos for the keys allowed them, text for the others), with *See this day* opening that day on the calendar; a long range adds cards as you scroll, and photos already shown aren't fetched again. The range isn't remembered, but it's in the screen's address, so a link like `/forecast/season?range=30` opens it. It's fetched only when you open it or pull to refresh (no background checks or notifications). The Season log always shows the server's notice: some states restrict sharing recent game sightings or trail-camera data during hunting season, and you're responsible for following your state's laws. Photos show in the Android app only. In the web app (iPhone, or any browser) the cards are text, with the note "Photos show in the Android app, not in the web app. On an iPhone, open your server's web page in Safari to see them."
- **Gallery** (the admin access key, or a Privileged share key the owner gave it; in the forecast's menu, and on the server's own pages): every photo the server has checked, whole pictures by day, newest first, like the phone's own gallery (the Season log is apart: visits by animal). Filter by camera or property and by animal (Buck, Doe, All deer, whatever your cameras have seen, or No animal, each with how many photos it has; your own fixes count; it needs a server that has it), or go to a date. Tap a photo for the large one (swipe, arrows, pinch or double-tap to zoom). For the admin key it says under the photo what the server takes it for, with *Wrong animal?* to fix it right there, the same picker as in the Season log. **Select** (or touch and hold) picks up to 50, one by one or a whole day: **Save** puts the original files, unchanged (for a Privileged key, clean copies like Share's), in the phone's photos (album *Cheap Hunter*; no permission is asked for, and one saved before isn't saved twice), and **Share** opens one share sheet with clean copies, without GPS or other hidden details. In a browser, Save goes to the downloads, as one zip when there are more than 10. No photo on the server is changed or deleted. Some states limit sharing trail-camera photos for hunting: check your state's regulations.
- **Wrong animal?** (the admin access key only; servers that have it): under each Season log card that shows a photo (a day, or a range such as Last 14 days) and under a photo opened full size ("Which one is wrong?" when a card has several animals, such as *Buck + Doe*: one kind, or all of them). A card with no photo (the web app's text cards, or a visit the server has no photo for) has no Wrong animal?: there's nothing to judge the animal from. It opens an in-page picker (never a pop-up) that first says what a fix changes (this photo only, or the whole visit with an *Only this photo* choice; on a photo opened full size, always only that photo, so one buck in a visit of does makes the card *Buck + Doe*; other animals in the photo are named as not changed), then big buttons in the server's order: Not an animal on top, Buck, Doe, Deer (not sure if buck or doe), Fawn and the usual others, the rest behind *More animals*, plus "How many at once?" (the number alone can be fixed too). Picking is the whole task: the picker closes, and the card or visit shows the new animal at once, with a small spinner until the server has it (nothing covers the screen); if it can't be saved, it goes back and says why, with *Try again*. To change it again, tap *Wrong animal?* again (no Undo step). After *Not an animal*, a server that finds more photos of the same stump or salt block shows them (the sure ones picked) to clear as well, with Undo. The fix counts on the server at once (visits, season log, forecast), and the picker says plainly that the server learns from it. The server keeps the owner's answer over any later model run, and keeps Person and Vehicle photos from share keys (but for a Privileged key the owner turned them on for). An older server says it needs an update. Nothing is saved on the phone.
- **Upload photos** (admin access key only; in the forecast's menu, on the Server screen, or Photos & storage): send trail-camera photos from the phone to your own forecast server. Pick the camera (or type a new camera's name; on servers that keep one, your default camera is picked already, and *Make this the default* changes it), tap *Choose photos (one or many)* (Android's Files picker, which keeps the camera's own file names such as IMG_0001.JPG and opens any folder, including an SD card's DCIM folder; touch and hold to select several; anything that isn't a JPEG is left out and the screen says how many), then *Upload*. Or, in the Android app, share photos from your trail-camera app or gallery to Cheap Hunter: this screen opens with them on the list, and says so when some can't be read or have lost their date. With more than one storage that can take uploads, *Save to* picks where they go: the storage that camera's photos are on already, or the server's default storage, unless you pick another. The screen stays on while photos upload, and may sleep again as soon as the upload ends, fails or is stopped, or you leave the screen. Leaving it doesn't stop the upload while the app is open: open *Upload photos* again and it shows the same one and how far it is. The first time for a storage the server shows its warning about writing to your storage, word for word, and it must be checked first. Photos go two at a time, each with its own progress bar, and are tried again when the signal drops; at the end a summary such as "42 added, 3 already there, 1 not a photo", with *Try those 2 again* (with how many) for any that didn't get through (photos already on the server are just skipped). Photos are sent only to your paired server, as they are (the server reads their date), and nothing about them is kept on the phone. If the server's photo storage is read-only (Google Drive, OneDrive, a shared link), it says so instead. A share key never sees it, and the server refuses uploads from share keys anyway. Some states restrict trail cameras or using their photos for hunting: check your state's regulations.
- **Photos & storage** (admin access key only; the forecast's Server screen): the server's photo drive (a USB flash drive or hard drive plugged into it, with a free-space bar and a low-space warning), its SFTP inbox (on or off, address, port, user and the server's host-key fingerprint, each with a Copy button; the password is never sent to the app), and SD-card import (on, off, or why it isn't available on that server). While the screen is open, a copy in progress shows live: what it's doing in plain words ("Copying photos from card CAM1…", "Checking copies…", "Done — safe to remove the card"), a progress bar, files done and skipped, speed and time left, with *Stop copying* (it asks first), plus the last few copies. The forecast shows a small *Importing photos* banner while a copy runs. It's text and numbers only (never photos), streamed from the server only while the screen is on show (it stops when you leave or the app goes to the background), and isn't saved on the phone. An older server says it needs an update.
- **Server settings** (admin access key only; the forecast's Server screen): opens the server's own web Settings inside the app, already signed in as admin, to change anything the web page can (cameras, location, photo source, models, backups and more). When the server has no location for some cameras, the forecast shows a red *No location set* banner that names the properties without one, says which property the sits under it are for, and has *Set the location*, which opens this page at *Location & time* (a share key is told the owner hasn't set it). The app asks the server for a one-time code (good for 60 seconds, once) and the page gets only that code, in the body of its first request, never in a web address; the admin access key is never given to the page and the page never shows it (to see it or make a new one, use a browser). Tap *Done* or Back to leave: the sign-in is ended on the server, and its cookie and anything else the page saved on the phone (its last camera, selection or theme) are cleared; unpairing or pairing another key does the same. Files can be chosen in the page, but downloads (such as saving a backup) need a browser. Over plain http it follows the same agreement as the rest of the app. A share key never sees it, and the server refuses share keys anyway. An older server without it says so.
- **Connections:** the app always tries `https://` first. If the server only answers over plain `http://`, the app asks before using it (nothing is sent with your key until you agree): a mild note for a home-network IP address (`10.x`, `172.16-31.x`, `192.168.x`, `127.x`, `169.254.x`, `localhost`, IPv6 `::1`, `fe80::`, `fc00::/7`), and a strong two-step warning for anything else (public addresses, host names, `nas.local`, Tailscale `100.64.x`), because over http anyone on the way can read your key. You're asked once per address; after that it just works. A server reached over http is switched to https on its own once it has https (checked quietly, at most once per launch). A server that has worked over https is never used over http: if its https breaks while plain http answers, the app says so and waits for https to work again. Set up https with the server's reverse-proxy guide. The phone app reaches any such server; the web app also needs the server to allow it (CORS).
- Forecast, activity and storage are text only. Photos come only on the Season log in the Android app, for the admin access key or a share key the server allowed photos, and in the Gallery, for the admin access key or a Privileged share key the owner gave it. They stay in memory, except the ones you tap Save or Share for in the Gallery. Shooting hours shown are approximate: check your state's regulations.

### Offline areas

- In **More → Offline maps**, frame an area and download basemap tiles plus all the parcel, public-land and elevation data inside it.
- Pause, resume, refresh or delete each area.
- While **Keep the land I look at for no-signal use** is on (*More → Data*), land data for areas you look at online is kept too.

### Search

Search for parcel IDs, your spots (by name, notes or game, e.g. "buck"), coordinates (decimal, DMS) and towns. A place or coordinate result drops a pin that shows the land there and can be saved as a spot. Town search needs a signal; everything else searches what's on the phone.

### Backup, restore and export

- **Back up my data** (*More*): one file with everything you made: spots and their photos, tracks, saved areas, landowner contacts, permission documents and settings. Send it anywhere from the share sheet. Add a password to encrypt it on the phone (AES-256, a `.chbk` file). A forgotten password can't be recovered.
- **Automatic backup (Android app only, not the web app):** choose one file once, on the phone or in any storage app that appears in the file picker (Proton Drive, Google Drive, Dropbox, Tresorit…), and the app keeps it up to date.
  - It only backs up after you change something, so it does no work otherwise.
  - It can be encrypted with a password. Only a key made from the password is kept on the phone, never the password itself.
  - Browsers don't let web apps save files on their own, so the web app can't do this.
- **Restore from a backup:** on any phone, Android app or web app. It adds to what's already there and deletes nothing. If you changed some of the same items on the phone since the backup was made, it asks whether to keep your changes or use the backup's copy. A backup file cut short (a download that didn't finish) is called incomplete, and nothing changes. Damaged items in a backup (a spot whose place isn't on the map, an area whose outline can't be read) are named before you restore and left out; the rest is restored, all or nothing.
- **GPX export:** spots, tracks and saved areas for other map apps and GPS units. A harvest or sighting carries its game (e.g. "Harvest · Deer · Buck") in the description with its notes; the date and time taken, weapon, weight and antler points are left out.

### Settings (at the bottom of More)

The toolbar's **More** (☰) page lists the hunting tools first (Offline maps, Spots, Tracks, Areas & lines, Landowner contacts, Weather, Forecast), then Help, then the settings: appearance (system, light, dark), units (imperial or metric), how to show map positions (an example of each: decimal, degrees-minutes-seconds, military grid), legal shooting light offset, scent cone length, whether Record asks before it starts, backups, data sources, keeping the land you look at for no-signal use, *Free up space* and deleting offline tiles. The *Legal* section has the disclaimer, the privacy statement and open-source licenses.

## Data sources (all public)

| Data | Source |
|---|---|
| Basemaps | USGS The National Map: Topo, Imagery (NAIP), Shaded Relief. Public domain, so offline caching is allowed. |
| Public land | USGS PAD-US 4.x (Fee Managers) |
| Terrain | USGS 3DEP elevation (≈30 m grid), stored with each offline area and for the stretch you navigate |
| Parcel lines | 27 states built in: AR, CO, CT, DE, FL, HI, ID, IN, MA, MD, ME, MN, MS, MT, NC, ND, NH, NJ, NY, OH, TN, TX, VA, VT, WA, WI, WV. See [docs/STATE_COVERAGE.md](docs/STATE_COVERAGE.md) for all 50 states |
| State hunting land | Tennessee TWRA wildlife management areas |
| Weather | National Weather Service, api.weather.gov (public domain, no key needed). Credited on the Weather screen with a link to weather.gov |
| Forecast weather | [Open-Meteo](https://open-meteo.com/), fetched by your own CheapHunter Forecast server (the app never contacts it). Data under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); the forecast screen shows "Weather data by Open-Meteo.com" with links to Open-Meteo and the license |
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

Cheap Hunter has no accounts, analytics or server. Everything you save stays on your phone. To work, it asks public services for data: USGS (map tiles, elevation), Esri ArcGIS Online (PAD-US public land), state and county GIS servers, some hosted by Esri ArcGIS Online, state universities or state contractors (property lines and state public land for the area on screen), the National Weather Service (forecast for your location; the last few areas' forecasts are kept on the phone for offline use), OpenStreetMap Nominatim (place searches), Google (only to resolve a maps.app.goo.gl short link you share or open with the app) and GitHub (the web app). If you pair your own CheapHunter Forecast server (optional), the app also talks to that server, and only to it, over https unless you agree to plain http, for its forecast (admins: also its status, its animal-model re-check (progress, Pause, Resume, Undo), the visits they log, the animal fixes they make (Wrong animal?, and photos they clear after Not an animal), their default camera for uploads and the share keys they make, change or revoke; admins and share keys allowed it: the season log, as text, when opened); for photos only on the Season log in the Android app, for the admin access key or a share key the server's owner allowed photos (shown, never saved on the phone; the web app asks for none), in the Gallery there, for the admin access key or a Privileged share key the owner gave it (only the photos you tap Save for go into your phone's own photos, and Share hands copies without hidden details to the app you pick), and for a linked Trail Camera spot's recent photos the same way, and in an admin's *Server settings*, which shows the server's own web page in the app. If that page's *Use my location* button asks for this phone's position (to fill in where your cameras are), the Android app asks you first and uses Android's location permission; the position goes only to your own server's page, and the answer isn't kept after the screen closes. With *Upload photos* (admin only), the photos you pick, or share to Cheap Hunter from another app, are sent to that server only, when you press Upload. A spot linked to one of its cameras shows that camera's forecast, recent visits (as counts) and photos while it's open, saved nowhere; with the admin access key, *Save to the server* on a linked spot sends that spot's location, facing and field of view to it, only after you confirm, and *Same spot as* and *Sees up to* send only the choice you pick. Admins also see the server's own *Check for new versions* switch (off by default): the app sends only that choice to your server; if it's on, your server, not the app, asks GitHub once a day for the newest version number, sending nothing about you, and the app shows the notice the server gives it (hiding it with its ✕ saves only that version number on the phone). The server gets its weather from Open-Meteo; the app sends Open-Meteo nothing (the credit link opens its site in your browser only when tapped). The key and the last forecast for each property and camera viewed (with their names; text only, kept for offline use and deleted on unpair or when the key stops working) stay on the phone and aren't in backups. A new server's setup link, if you scan it in the app, opens in your browser (https only); the app doesn't fetch it. Official record sites open in your browser only when you tap them, and so does the optional tip page (Ko-fi, from *More → Support the project*); the app loads nothing from it. Android doesn't back up Cheap Hunter's data to the cloud or copy it to a new phone; use *More → Back up my data* instead, or turn on automatic backup (Android), which writes to one file you choose; if that's in a storage app, that app uploads it under its own terms. Sharing a spot sends only what you check, through your phone's share sheet (never its forecast-camera link or anything from the server), and photos go without their hidden GPS and camera data. Android System WebView, the part of Android that draws the app's screens, would on its own contact Google's autofill server (content-autofill.googleapis.com) when you use a text box such as place search, and turning autofill off in Android's settings doesn't stop it; the Android app blocks that request on the phone, so it isn't sent. Only on a phone whose Android System WebView is too old for that block (update it from the Play Store) does it still go to Google, with your internet address; it's encrypted, and WebView's published source code says it holds coded summaries of the page's text boxes, not what you type. In the web app, your browser's own autofill settings apply.

The app never keeps or shows owner information from land records (Texas's service sends whole records, and everything but the parcel ID, county and acres is discarded before storage): from parcel data it keeps only lines, acres, parcel ID, county and the source's record link (in New Jersey, lines and acres only). Owner details stay on the government's own site, so if a county record is about you, ask that county. What you add yourself in the permission tracker (a landowner's name, phone number, email, notes, signed permission documents) is saved on your phone and in every backup you make (including automatic backups; a backup without a password can be read by anyone who has the file), is never sent anywhere else by the app (unless you share it yourself), and is yours to keep or delete. The tracker shows this note right at its boxes; on New Jersey parcels it adds that some people's names and contact details are protected by law (Daniel's Law), so save only details the landowner gave you for this purpose. Data from older versions that showed owner information is erased on start-up and after restoring a backup.

Privacy questions: **cheaphunter.0l42v@simplelogin.com**.

## Tests

```bash
npm test             # unit + component tests (Vitest, Vue Test Utils, real SQL on node:sqlite)
npm run test:live    # contract tests against the real government services (needs network)
npm run typecheck
npm run check-sources -- tx   # print a live sample record from one (or every) data source
```

Tests live in `tests/` and cover geo math, every data source's normalization, ArcGIS paging and identify fallback, sync logic, offline tiles, weather, solunar, settings, track recording, icon names, the disclaimer gate and the map cards.

### Screenshots

`node scripts/dev/screenshots.mjs` re-takes the README screenshots (`docs/screenshots/*.png`) after `npm run build:web`.
It serves `dist/` locally, loads made-up spots, a track and a hunt area through the app's own *Restore from a backup*,
and drives a headless Chromium with a fresh, throwaway profile at a phone-sized viewport. The demo location is public
land only (inside the Gila Wilderness, Gila National Forest, New Mexico), with property lines off. It needs Node and
ImageMagick 7 (`magick`); Playwright and its Chromium are installed on first run into `~/.cache/cheaphunter-screenshots`
(or `SHOTS_TOOLS`), not into the repo. Map tiles, land data, elevation and weather come from the same government services
the app uses; nothing is signed in to. See the top of the script for details.

`node scripts/dev/guide-screenshots.mjs` re-takes the [user guide](docs/user-guide.md) pictures (`docs/images/*.webp`) the
same way, at a place checked to be public land only with no private parcel in view (inside Catoosa Wildlife Management
Area, Tennessee; see the top of the script for how it was checked). With `CHFORECAST=/path/to/CheapHunterForecast` it
also starts that repo's made-up demo server on 127.0.0.1 and takes the trail-cam forecast pictures (pairing, Season
log, Upload photos, Server settings, Photos & storage and the spot-to-camera link), with made-up storage status and
made-up camera locations. `SHOTS_ONLY=map,spots` retakes only some groups.

The user guide is built from one short how-to per task in `docs/howto/` (one file each, listed by section in
`docs/howto/sections.txt`), and the safety notes they point to are in `docs/disclaimers.md`.

## Running it

Cheap Hunter is a Vue 3 + Ionic app packaged for Android with Capacitor 9 (Android 8.0 and newer). You need Node 22+, a Java 21 JDK (Android Studio 2026.1.4 or newer brings one), the Android SDK (Android Studio's setup wizard puts it in `~/Android/Sdk`) and an emulator or a phone with USB debugging.

```bash
npm install
npm run android      # boots the emulator if needed, starts Vite, installs + opens the app
npm run dev          # or just the web app in a desktop browser (no GPS tracking / camera)
```

`npm run android` loads the app from the Vite dev server, so code edits show up on the device right away. Gradle only runs again when something native changed (plugins, the `android/` project, `capacitor.config.ts`). In VS Code, *Run & debug on Android emulator* does the same and attaches the debugger to the app's WebView; `chrome://inspect` works too.

Release build by hand: `npm run build && npx cap sync android && (cd android && ./gradlew assembleRelease)`.

## Releases (for maintainers)

Every push to `master` runs the tests, then builds a signed Android APK and publishes it as a new **GitHub Release** (`v1.2.<build number>`). Just push; there's nothing to tag or bump. Pull requests build the APK as an artifact without releasing. Work on a branch off `master` and open a PR to get a build without a release. There is no native iOS app: iPhone and iPad users install the web app, which `web.yml` deploys to GitHub Pages.

- The version is set automatically per build (`1.2.<run number + 30>`; the offset keeps versions above the 1.2.25 release from before the repo was recreated). `android/app/build.gradle` derives Android's `versionCode` from it, so every release installs as an update.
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
src/server/         the same screens built as pages for a CheapHunter Forecast server (npm run build:server)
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
docs/howto/         one how-to per task (the source of docs/user-guide.md and the searchable How-to guide)
docs/images/        pictures for the how-tos (scripts/dev/guide-screenshots.mjs re-takes them)
docs/disclaimers.md the safety and legal notes the how-tos point to
docs/install/       screenshots for the install guide
docs/screenshots/   app screenshots for this README (scripts/dev/screenshots.mjs re-takes them)
```

## Not yet done / next steps

- Downloads run in the WebView. If the OS suspends the app mid-download, resume it from *Offline maps*.
- State hunting-unit (GMU) boundaries vary by state and aren't wired in yet. They could be added as more `public`-kind sources.
- No accounts or cloud sync. All data lives on the device; keep a copy with a backup (automatic in the Android app).

## Support the project

Like CheapHunter? It's free and always will be. If it helped you,
[tip whatever it was worth to you](https://ko-fi.com/cheaphunter). It keeps the updates coming. ☕

Tips are optional, aren't tax-deductible, and don't buy support or features. The software stays as is under the
GPL. There are no ads, no paid tiers, no in-app payment and no tracking: *More → Support the project* only opens
the tip page in your browser, and the app loads nothing from it.

## Contributing

See [Contributing](CONTRIBUTING.md) for the documentation, screenshot and test requirements for every change.

## License

Copyright (C) 2026 ilikehamradio

Cheap Hunter is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. It is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See [LICENSE](LICENSE) for the full text.

The "Get it on Obtainium" button is from the [Obtainium](https://github.com/ImranR98/Obtainium) project (GPL-3.0), which
isn't affiliated with Cheap Hunter.

Map tiles, parcel lines, public-land boundaries and weather come from the government services listed above under their own terms. They're fetched by the app at runtime and aren't part of this repository or covered by this license. Linked government record sites have their own terms. None of this data is guaranteed to be accurate; property lines are approximate and not a legal survey.
