# Cheap Hunter user guide

This guide walks through Cheap Hunter one screen at a time. Each section has numbered steps, a picture of what you
should see and tips for when something doesn't work. You don't need any tech know-how. If you can send a text
message, you can do all of this.

> **About the pictures.** The map pictures were taken inside **Catoosa Wildlife Management Area** in Tennessee,
> state land managed by the Tennessee Wildlife Resources Agency (TWRA). Every map in this guide shows only that public
> land, with no private property in view. The spots, track, hunt area and harvest are made up. The trail-cam
> forecast pictures use the forecast server's made-up demo data. Your screens will show your own places and dates.

> **Please read.** Cheap Hunter is a guide, not the final word. Property lines are approximate and are **not a
> survey**. Public-land boundaries, access, weather, legal light and sun and moon times can be out of date or wrong.
> The app does **not** give you permission to enter or hunt any land. Always check your state's regulations
> for seasons, legal hours, permits and land access. Get permission for private land, and confirm boundaries on
> the ground.

## Contents

1. [Install and first start](#1-install-and-first-start)
2. [The map](#2-the-map)
3. [Map layers and basemaps](#3-map-layers-and-basemaps)
4. [Public land](#4-public-land)
5. [Property lines and the parcel lookup](#5-property-lines-and-the-parcel-lookup)
6. [Landowner contacts and written permission](#6-landowner-contacts-and-written-permission)
7. [Search](#7-search)
8. [Spots](#8-spots)
9. [Harvest and sighting records](#9-harvest-and-sighting-records)
10. [Sharing a spot or your location](#10-sharing-a-spot-or-your-location)
11. [Navigate to a spot](#11-navigate-to-a-spot)
12. [Measure distance and area](#12-measure-distance-and-area)
13. [Saved areas and lines](#13-saved-areas-and-lines)
14. [Tracks](#14-tracks)
15. [Wind and the scent cone](#15-wind-and-the-scent-cone)
16. [Hunt conditions (Hunt Wx)](#16-hunt-conditions-hunt-wx)
17. [Offline areas](#17-offline-areas)
18. [Trail-cam forecast](#18-trail-cam-forecast)
19. [Back up, restore and export](#19-back-up-restore-and-export)
20. [Settings](#20-settings)
21. [Data sources and adding your county](#21-data-sources-and-adding-your-county)
22. [Privacy, licenses and the disclaimer](#22-privacy-licenses-and-the-disclaimer)
23. [Quick fixes](#23-quick-fixes)

---

## 1. Install and first start

Cheap Hunter isn't in the Play Store or App Store. You have two choices:

- **Any phone (iPhone, iPad or Android):** the web app. Open
  **https://ilikehamradio.github.io/cheapHunter/** and add it to your home screen. The README has
  [step-by-step pictures for iPhone and Android](../README.md#web-app-any-phone).
- **Android only:** the full app, installed and kept up to date with Obtainium. See
  [Android (Obtainium)](../README.md#android-obtainium) in the README, with pictures for every step.

The full Android app also records tracks with the screen off, makes automatic backups and opens map links and
coordinates other apps send you. Everything else works the same in both.

### The first-start notice

The first time you open Cheap Hunter, it shows a notice about what the app can and can't promise.

1. Read the notice. The button at the bottom says **Scroll to the end to continue**.
2. Scroll all the way down.
3. Tap **I understand and agree**.
4. When your phone asks, **allow location**. Cheap Hunter uses it to show where you are on the map. Your location
   stays on the phone.

<p>
<img src="images/start-disclaimer.webp" width="260" alt="The first-start notice: Read before using Cheap Hunter, with the button saying Scroll to the end to continue">
<img src="images/start-disclaimer-accept.webp" width="260" alt="The end of the notice, with the I understand and agree button">
</p>

**If it doesn't work**

- *The button stays grey.* Scroll right to the end of the text. The button turns green there.
- *The map doesn't show where you are.* Location was turned down. On iPhone: Settings → Privacy & Security →
  Location Services → Safari Websites → While Using the App (web app). On Android: Settings → Apps → Cheap Hunter
  (or your browser) → Permissions → Location.

You can read the notice again any time under *Settings → Disclaimer & terms*.

---

## 2. The map

<img src="images/map-overview.webp" width="300" alt="The main map: a search bar on top, the coordinates of the map center below it, spots, a red track, a yellow hunt area, round buttons on the right and a toolbar at the bottom">

What's on the screen:

- **Search bar** (top): find places, coordinates, parcel IDs and your spots. See [Search](#7-search).
- **Coordinate pill** (under the search bar): the coordinates of the **center of the map**. Tap it to share or
  copy them. See [Sharing](#10-sharing-a-spot-or-your-location).
- **GPS pill** (beside the coordinates, and on Tracks while recording): how far off your blue dot may be and how
  much to trust it, e.g. "±26 ft · Good". **Good** is within 33 ft (10 m), **Fair** within 100 ft (30 m), **Poor**
  is further off, and **No fix** means no new position for 15 seconds (2 minutes in the web app, where the browser may only update when you move). The light-blue circle around the blue dot
  is the same distance. Under heavy cover GPS drifts: stand still for a moment or step into an opening before
  you mark a spot. Tap the pill for the **GPS page**: the rating, your coordinates (Copy), altitude, speed and the last 5 minutes of accuracy, live while it's open. The pill shows only while the app is using your location, and uses no extra
  battery.
- **Round buttons** (right side), from the top:
  - **Layers**: basemaps and what's shown on the map.
  - **My location**: centers the map on you. Tap it again to cycle through *follow me, heading up* (the map turns
    with the way you face), *follow me, north up* and *off*. Moving the map with your finger stops following.
  - **Mark my location** (pin with a plus): makes a new spot where you are standing.
  - **Wind**: draws your scent cone. See [Wind and the scent cone](#15-wind-and-the-scent-cone).
  - **Compass**: shows when the map is turned. Tap it to put north back up.
- **Toolbar** (bottom): **Spots**, **Track**, **Measure**, **Forecast** (your trail-cam Hunting Forecast, see
  [Trail-cam forecast](#18-trail-cam-forecast)), **Hunt Wx** and **Settings**. Offline areas are in **Settings → Offline
  maps**.
- **Blue dot**: you.
- **Shaded color**: public land. Here the whole map is blue-shaded because it's all state land.

### Moving around

1. Drag with one finger to move the map.
2. Pinch with two fingers to zoom in and out. Twist two fingers to turn the map.
3. Tap empty map to see the land there (see [Public land](#4-public-land)).
4. **Press and hold** on the map to make a new spot there (see [Spots](#8-spots)).

**If it doesn't work**

- *The map is blank or grey.* You have no signal and haven't downloaded this area. See
  [Offline areas](#17-offline-areas).
- *The map keeps jumping back to you.* Following is on. Drag the map once, or tap the location button until it's off.

---

## 3. Map layers and basemaps

1. Tap the **Layers** button (the stacked squares at the top of the right-side buttons).
2. Under **Basemap**, pick **Topo**, **Satellite** or **Shaded Relief**.
3. Under **Land ownership**, switch layers on or off:
   - **Property lines**: tax parcel boundaries from county or state records.
   - **Acreage labels**: the acres of each parcel, written on the map.
   - **Public land (PAD-US)**: federal, state, local and conservation land, colored by who manages it.
   - **Color parcels by permission status**: colors the parcels you're tracking in your landowner list.
4. **Parcel shading** sets how dark tax parcels are filled, from *Lines only* to 35%.
5. Under **Your data**, show or hide your spots, tracks and saved areas.
6. Scroll down to the **Legend**: what each public-land color means.
7. Tap the back arrow to return to the map.

<p>
<img src="images/layers.webp" width="260" alt="Map Layers screen: Topo, Satellite and Shaded Relief buttons, and switches for property lines, acreage labels, public land and permission colors">
<img src="images/layers-legend.webp" width="260" alt="The legend: colors for Bureau of Land Management, Forest Service, National Park Service, Fish and Wildlife Service, state land and others">
</p>

A **dashed outline** on public land means it's closed to the public.

<p>
<img src="images/map-satellite.webp" width="260" alt="The same map on the Satellite basemap, showing forest">
<img src="images/map-dark-relief.webp" width="260" alt="The map on Shaded Relief with the app in dark colors">
</p>

All three basemaps come from USGS The National Map, so they can be saved for offline use.

**If it doesn't work**

- *Satellite is blurry when zoomed far in.* That's as sharp as the free government imagery gets for that spot.
- *A layer is on but nothing shows.* Some layers only appear when you zoom in. Property lines also need a covered
  state or your county added (see [Data sources](#21-data-sources-and-adding-your-county)).

---

## 4. Public land

Public land comes from the USGS PAD-US database, which covers the whole country. In Tennessee the app also shows TWRA
wildlife management areas.

1. Make sure **Public land (PAD-US)** is on under **Layers**.
2. Tap anywhere on shaded land. A card slides up from the bottom with the kind of land, its name and acres, who
   manages it and whether the public can get in.
3. Tap **Details** for more.

<p>
<img src="images/land-public-card.webp" width="260" alt="A card at the bottom of the map: State Land, 79,207 acres, Catoosa Wildlife Management Area, State Fish and Wildlife, Restricted Access">
<img src="images/land-public-details.webp" width="260" alt="Public Land details: managed by State Fish and Wildlife, public access Restricted Access, local manager Tennessee Wildlife Resources Agency">
</p>

The details screen shows:

- **Managed by** and, if different, **Owned by**: the agency, never a person.
- **Public access**: open, restricted (permit, season or other limits) or closed.
- **Designation** and **Local manager**, when the data has them.
- **Location**: its size and its center point. Tap **Copy** to copy the center's coordinates.
- **Show on map**: goes back to the map, framed on this land.

> PAD-US shows who owns the land, not the hunting rules. "Restricted Access" usually means permits, quota hunts or
> seasons apply. Always check the managing agency's regulations, seasons and closures before you go.

**If it doesn't work**

- *Tapping shows a parcel instead.* With property lines on, a tap picks the parcel first. Turn **Property
  lines** off under Layers to tap public land.
- *Nothing happens.* The land data for this area hasn't loaded. Wait for signal, or download the area first.

---

## 5. Property lines and the parcel lookup

In 27 states Cheap Hunter has property lines built in. Elsewhere you can add your county (see
[Data sources](#21-data-sources-and-adding-your-county)). For every parcel the app keeps **only** its lines, acres,
parcel ID and county. **It never downloads or shows who owns the land.** To find the owner, you open the county's
or state's own record site.

### See the property lines

1. Tap **Layers** and switch on **Property lines**.
2. Go back to the map. Lines appear between tax parcels.

<img src="images/land-parcel-lines.webp" width="260" alt="The map with property lines switched on. This whole view is inside one large state-owned tract, so no lines cross it">

This picture is inside one very large state-owned tract, so there's no line across it. On mixed land you'll see a
line at every tract boundary.

### Look up a parcel

1. Tap inside the parcel. A card slides up with the parcel ID, the acres and the county. At the top it says
   **Tax parcel**, or **Public land** when the app's public-land maps cover the whole parcel (see the note below).
2. To find out who owns it, tap the green **Who owns this? Open the official record** button. Cheap Hunter opens the
   county's or state's own record site in your browser (in Tennessee, the state's TPAD tax record). The owner's name
   is shown there, by the government, not by Cheap Hunter.
3. Tap **Details** for the full parcel screen.

<p>
<img src="images/land-parcel-card.webp" width="260" alt="Parcel card: Tax parcel, 46,223 acres, the parcel ID, Cumberland County, and the green Who owns this? Open the official record button for the State tax record (TPAD)">
<img src="images/land-parcel-details.webp" width="260" alt="Parcel details screen: Tax parcel, parcel ID and acres, Who owns this? with the official record button, then the permission tracker">
</p>

On the details screen:

- **Who owns this?**: the official-record button again.
- **Permission tracker**: see [Landowner contacts](#6-landowner-contacts-and-written-permission).
- **Parcel**: the parcel ID (tap **Copy** to copy it, e.g. to give to the county office), county, size, center point
  and which public data source the lines came from.
- **Show on map** and **Share location**. Sharing sends only the location, never owner information.

<img src="images/land-parcel-location.webp" width="260" alt="The lower part of the parcel screen: parcel ID with Copy, county, size, center with Copy, source, and Show on map">

> **"Tax parcel" or "Public land"?** The property-lines layer is the county tax map, and a tax record doesn't say
> whether land is public or private. So Cheap Hunter calls a parcel a **Tax parcel**, and says **Public land**
> (with the area's name and manager, e.g. "On public land: Catoosa WMA - Crooked Fork (Tennessee Wildlife Resources
> Agency)") only when its public-land maps (PAD-US, and TWRA areas in Tennessee) cover the whole parcel. If the
> public-land data hasn't loaded, or covers only part of the parcel, it says Tax parcel. Either way, check the
> boundary on the ground and your state's regulations, and use the official record to confirm who owns a tract.
>
> In the pictures above the card says **Tax parcel**: this state tract is so big (46,000 acres) that parts of it
> lie outside the mapped WMA boundary, so the app doesn't claim all of it is public. A pin dropped inside the WMA
> says **Public land** (see [Search](#7-search)).

**If it doesn't work**

- *No official record button, just "Ask the county assessor's office".* That county or state has no public record
  link. Call or visit the county assessor.
- *New Jersey shows lines and acres only.* New Jersey's Daniel's Law protects some people's home addresses, so the
  app leaves out parcel IDs there. Ask the municipal tax assessor or county tax board.
- *The official site says it can't find the parcel.* Copy the parcel ID from the details screen and search for it
  on that site yourself.

---

## 6. Landowner contacts and written permission

The permission tracker is your own notebook for asking landowners. **You type everything in yourself.** None of it
comes from land records, and it stays on your phone.

### Track a request

1. Tap a parcel, then **Details**.
2. Scroll to **Permission tracker**.
3. Tap a status: **Not contacted**, **Letter sent**, **Called / visited**, **Waiting on reply**, **Permission
   granted** or **Denied**.
4. If you like, type the landowner's name, phone and email, and notes (who you talked to, their rules, dates).
5. Tap **Save**. If you entered a phone number, a **Call** button appears.

<img src="images/land-permission-tracker.webp" width="260" alt="The permission tracker: status buttons, boxes for the landowner's name, phone, email and notes, a Save button, and the Written permission section with Camera, Photos and PDF buttons">

### Keep written permission with you

1. On the same screen, under **Written permission**, tap:
   - **Camera** to photograph a signed permission slip,
   - **Photos** to add a screenshot of an email or text, or
   - **PDF** to attach a PDF.
2. Tap a saved page to view it full screen. From there you can **share** it (say a warden asks) or delete it.
3. Long-press a page to delete it.

Permission documents work offline and go into your backups.

### See everyone you're tracking

1. Tap **Settings**, then **Landowner contacts**.
2. Tap a status at the top to filter, or **All**.
3. Tap a row to open that parcel.

<img src="images/land-contacts-empty.webp" width="260" alt="Landowner Contacts screen with no landowners tracked yet">

Under **Layers**, **Color parcels by permission status** colors the parcels you're tracking on the map: green for
granted, red for denied and so on.

**If it doesn't work**

- *No permission tracker on the screen.* It's on parcel screens only, not on public-land screens.
- *The camera doesn't open.* Allow camera access: on Android, Settings → Apps → Cheap Hunter → Permissions.

---

## 7. Search

Tap the search bar at the top of the map. You can type:

| Type this | To find |
|---|---|
| `36.0795, -84.8652` or `36°04'46"N 84°51'55"W` | Coordinates (decimal or degrees-minutes-seconds) |
| A spot's name, notes or game, e.g. `stand` or `buck` | Your spots |
| A parcel ID | A parcel the phone has already loaded |
| The name of public land | Public land the phone has already loaded |
| A town or a place name, then **Search places** | Places, from OpenStreetMap (needs signal) |

### Go to coordinates

1. Tap the search bar and type or paste the coordinates.
2. Tap **Go to coordinates**.
3. The map drops a red pin there, and a card shows the land under it.
4. From the card: **Details** opens the land, **Save spot** makes it a spot, **Copy** copies the coordinates.
5. Tap the **X** on the card to remove the pin.

<p>
<img src="images/search-coordinates.webp" width="260" alt="Search screen with 36.0795, -84.8652 typed in and a Go to coordinates result">
<img src="images/search-pin.webp" width="260" alt="A red pin on the map with a card: Dropped pin, the coordinates, Public land with the parcel ID, On public land: Catoosa WMA - Crooked Fork (Tennessee Wildlife Resources Agency) and a note to check the boundary and regulations, and Details, Save spot and Copy buttons">
</p>

### Find your spots, parcels and places

<p>
<img src="images/search-spots.webp" width="200" alt="Searching for stand finds the spot Ridge stand with its notes">
<img src="images/search-parcel-id.webp" width="200" alt="Searching for a parcel ID finds the one parcel with that ID among the downloaded land records">
<img src="images/search-places.webp" width="200" alt="Searching for Catoosa Wildlife Management Area finds it in the downloaded land records and, after Search places, under Places">
</p>

1. Type a few letters of a spot's name or notes. Matching spots show right away. Tap one to fly to it.
2. Type a parcel ID exactly as the county writes it. Only parcels the phone already has (from browsing or an offline
   area) are found.
3. For a town or landmark, type it and tap **Search places**. This one needs signal. Results come from OpenStreetMap
   (Nominatim).

**If it doesn't work**

- *A place isn't found.* Try the town name only, or add the state ("Crossville, TN").
- *A parcel ID isn't found.* Browse to that area with signal first, or download it as an offline area. In Texas,
  parcel-ID search only covers areas you've downloaded or browsed.

---

## 8. Spots

Spots are your marked places: stands, blinds, cameras, scrapes, rubs, bedding, food, water, sightings, harvests,
parking, gates and more. There are 20 types, each with its own icon.

### Make a spot

There are four ways:

- **Press and hold** the map where you want it.
- Tap the **Mark my location** button (pin with a plus) to mark where you stand.
- Tap **Spots** → **Add spot**, then type or paste the coordinates.
- Tap **Save spot** on a search pin.

Then:

1. Type a **name** at the top, e.g. "Creek bottom camera".
2. Pick a **Type** from the grid.
3. Add **Notes**: the wind it works on, your entry route, camera card dates.
4. Add **Photos** with **Camera** or **Library**. Tap a photo to see it full size, or tap its **X** to remove it.
5. Check the **Location**. You can edit the latitude and longitude. Pasting "36.08, -84.86" into either box fills both.
6. Tap **Save**. (Tap **Cancel** to throw a new spot away. Nothing is saved until you tap Save.)

<p>
<img src="images/spot-new.webp" width="200" alt="A new spot named Creek bottom camera: Navigate here with Walking, UTV and Truck, and the Type grid">
<img src="images/spot-type.webp" width="200" alt="Trail Camera picked in the Type grid, with Notes and Photos below">
<img src="images/spot-location.webp" width="200" alt="The Location section: latitude and longitude boxes, distance from you, Copy coordinates, Show on map, Show scent cone from here, and the Cancel, Share and Save buttons">
</p>

Under **Location** you also get the distance and direction from you, **Copy coordinates**, **Show on map** and
**Show scent cone from here**.

### The spots list

1. Tap **Spots** on the toolbar.
2. Tap a type at the top (**Tree Stand**, **Harvest**…) to show only that type. Tap **All** to show them all again.
3. Each row shows the type, the game and date taken for harvests and sightings, the distance and direction from the
   map center, and the date. Its buttons **share** the spot, **show it on the map** or **delete** it.
4. Tap a row to open the spot.

<p>
<img src="images/spots-list.webp" width="260" alt="Spots list with type filters and rows such as Ridge buck, Gobbler sighting, Rub cluster and North-face bedding">
<img src="images/spots-list-filter.webp" width="260" alt="Spots list filtered to Harvest, showing only Ridge buck">
</p>

**If it doesn't work**

- *Long-press does nothing.* Hold still for about a second. Moving your finger cancels it. If you're measuring,
  tap **Done** first.
- *Save is grey.* The coordinates aren't valid. Check the red note under the latitude or longitude box.

---

## 9. Harvest and sighting records

**Harvest** and **Sighting** spots take the game and, if you want, its kind: deer (buck, doe, fawn), turkey
(gobbler, jake, hen), hog, elk, moose, bear, coyote, waterfowl, upland birds, small game, or type in any other.

A harvest can also hold its details. All of them are optional:

- **Date and time taken.** A new harvest starts at "now". Tap the box to change it with your phone's date and time
  picker. A harvest saved before this field existed shows **Not set**: tap **Now**, or **Use date marked** to use the
  day you made the spot.
- **Weapon**: rifle, bow, crossbow, muzzleloader, shotgun, handgun, or **Other** (type it in).
- **Antler points** (bucks and bulls) and **Weight**, in **lb** or **kg**.

### Log a harvest

1. Make a spot where you took the animal, or open an existing one.
2. Under **Type**, tap **Harvest**.
3. Under **Game**, tap the animal, e.g. **Deer**, then its kind, e.g. **Buck**.
4. Under **Harvest details**, set the date and time taken, the weapon, the points and the weight.
5. Add notes and photos if you like, then tap **Save**.

<p>
<img src="images/spot-harvest-game.webp" width="260" alt="The Game section with Deer and Buck picked, and Harvest details below">
<img src="images/spot-harvest-details.webp" width="260" alt="Harvest details: date and time taken 11/15/2026 6:40 AM, weapon Bow, 8 antler points, 165 lb">
</p>

> This is your own log, not a harvest report. Check in or tag your harvest as your state requires.

Harvest details stay on your phone and in your backups. When you share the spot they're left out unless you check
them (see the next section). GPX exports leave them out too. If you change a spot to another type, the game and
harvest details are dropped when you save.

---

## 10. Sharing a spot or your location

### Share a spot

1. On the spots list, tap the share button on a row. Or open the spot and tap **Share**.
2. A checklist shows what will be sent: name, type, game, coordinates with a map link, notes, date marked and photos.
   A harvest's details (date and time taken, weapon, points, weight) are listed but **not checked**. They only go
   if you check them.
3. Uncheck anything you don't want to send.
4. Tap **Share** and pick an app (texts, email, Signal…).

<p>
<img src="images/spot-share.webp" width="260" alt="Share this spot: a note that some states restrict sharing game locations in season, and checkboxes for name, type, coordinates, notes and date marked">
<img src="images/spot-share-harvest.webp" width="260" alt="Sharing a harvest: the harvest details line is unchecked">
</p>

Photos are saved again first, so their hidden data (GPS position, camera model, times) doesn't go with them.

> Some states restrict sharing game locations or trail-camera images during the season. Check your state's
> regulations before you share.

### Share where you are (or any point on the map)

1. Move the map so the place is in the center (or let it follow you).
2. Tap the **coordinate pill** under the search bar.
3. Pick:
   - **Take photo & share**: stamps the coordinates and time onto a new photo, so they arrive even through apps that
     drop the message text.
   - **Attach image & share**: the same, with a photo you already have.
   - **Share coordinates**: sends them as text with a Google Maps link.
   - **Copy coordinates**: puts them on the clipboard.
   - **Show as …**: switches between decimal, degrees-minutes-seconds and MGRS.

<img src="images/map-coordinates-menu.webp" width="260" alt="The coordinate menu: Take photo and share, Attach image and share, Share coordinates, Copy coordinates, Show as degrees, minutes, seconds">

### Open a location someone sent you (Android app)

Cheap Hunter shows up when you **Share** or **Open with** a map link (Google, Apple, OpenStreetMap, geo: links) or
a text with coordinates in it. Select the text or the link and pick **Cheap Hunter**. The spot opens on the map
with the land there, ready to save. Google short links (maps.app.goo.gl) need signal to look up.

**If it doesn't work**

- *"Copied (this device has no share sheet)".* Some browsers can't share. Paste the text into your messaging app
  yourself.

---

## 11. Navigate to a spot

1. Open a spot (from **Spots**, or tap it on the map).
2. Under **Navigate here**, pick **Walking**, **UTV / ATV** or **Truck**.
3. Tap **Start navigation** (or **Drive there** for Truck).

<img src="images/spot-stand.webp" width="260" alt="The Ridge stand spot with Walking picked and the Start navigation button">

While navigating:

- The orange banner shows the **distance**, the **direction** (e.g. NNE 27°) and an **ETA** that allows for the
  terrain. The arrow points the way to go.
- The dark strip under it shows the **climb**, the **descent**, the **steepest grade**, an **elevation profile**
  and how far above or below you the spot is.
- The buttons at the bottom: **Follow me**, **North up / Facing** (the map turns with you), the travel mode,
  **Map app** (road directions in Waze, Organic Maps, Google Maps…) and **End**.
- When you get there it says **Arrived**.

<img src="images/navigate.webp" width="300" alt="Navigating to Ridge stand: 890 yards, NNE 27 degrees, about 16 minutes, 22 feet up and 374 feet down, an elevation profile, and the Following, North up, Walking, Map app and End buttons">

The line and the distance are worked out on the phone, so they work with no signal. The terrain needs elevation
data: it's saved with offline areas, and for the stretch you navigate while you have signal.

**If it doesn't work**

- *"Waiting for GPS…"* Step outside or wait a moment. Check that location is allowed.
- *The arrow spins.* Hold the phone flat and away from metal. On iPhone, tap the locate button once so the app can
  use the compass.

---

## 12. Measure distance and area

1. Tap **Measure** on the toolbar.
2. Tap the map to add points. Tap a spot's icon to measure from or to that spot's exact position. Or tap **Spot**
   to pick **My location** or a spot from a list, nearest first.
3. The bar at the bottom shows the total distance, and the names of the ends when they're spots or you
   ("0.99 mi · Point → Truck parking").
4. Tap **Distance** to switch to **Area**: you get the acres and the perimeter.
5. **Undo** removes the last point.
6. To keep it, tap **Save**, type a name and tap **Save** again. It's kept as a hunt area (or a route, for a line) on
   the map.
7. Tap **Done** to finish.

<p>
<img src="images/measure-distance.webp" width="200" alt="Measuring: four points joined by a blue line, 0.99 miles, from a point to Truck parking">
<img src="images/measure-area.webp" width="200" alt="Area mode: the same points as a shape, 1.63 acres, perimeter 1.89 miles">
<img src="images/measure-save.webp" width="200" alt="Saving the shape with the name Lower bench">
</p>

---

## 13. Saved areas and lines

1. Tap **Settings**, then **Areas & lines**.
2. Each row shows the name, whether it's an area or a line, its size and the date.
3. Tap a row to see it on the map. Tap the trash can to delete it.

<img src="images/areas.webp" width="260" alt="Areas and Lines: Lower bench, 1.63 acres, and Bench hunt area, 22.07 acres">

---

## 14. Tracks

A track is a recording of where you walked: handy to find your way back to the truck, or along a blood trail.

1. Tap **Track** on the toolbar to start. A red **Recording track** label shows at the top of the map.
2. Tap **Stop** on the toolbar to stop. The track is saved.
3. To see your tracks, **press and hold Track**, or go to **Settings → Tracks**.
4. Each track shows its distance and time. The switch shows or hides it on the map, and the trash can deletes it.
   Tap a track to see it on the map.

<p>
<img src="images/track-recording.webp" width="260" alt="The map while recording, with the red Recording track label and the Stop button on the toolbar">
<img src="images/tracks.webp" width="260" alt="Tracks screen: Start recording, and the track Walk in to the ridge stand, 0.64 miles, 12 minutes">
</p>

- **Android app:** records with the screen off and needs no signal.
- **Web app:** recording stops when the screen locks or you switch apps. Browsers don't get GPS in the background.

Tracks can be exported for other apps as GPX (see [Back up, restore and export](#19-back-up-restore-and-export)).

---

## 15. Wind and the scent cone

1. Tap the **Wind** button on the map (the wavy lines).
2. A cone is drawn **downwind** from you: where your scent goes. The label at the top says the wind and which way
   your scent drifts ("Wind SW 6 mph · scent → NE").
3. The cone gets wider as the wind gets lighter, because light wind swirls more.
4. Tap the label's **X**, or the Wind button again, to hide it.

<img src="images/wind-scent-cone.webp" width="300" alt="A red scent cone drawn northeast from the blue dot, with the label Wind SW 6 mph, scent to NE">

To draw the cone from a stand instead of from you, open the spot and tap **Show scent cone from here**. Set the
cone's length under *Settings → Scent cone length*.

The wind comes from the National Weather Service forecast. The last forecast is kept on the phone, so the cone works
offline until that forecast runs out.

---

## 16. Hunt conditions (Hunt Wx)

1. Tap **Hunt Wx** on the toolbar.
2. At the top: the temperature, the sky, the **wind** and which way your scent drifts. Tap **Show scent cone on
   map** to see it.
3. **Today's hunting times**: legal light starts, sunrise, sunset and legal light ends.
4. **Moon & solunar**: the moon phase, moonrise and moonset, and the solunar **major** and **minor** periods.
5. **Hourly wind**: the wind direction, speed, temperature and chance of rain by hour. Past hours are greyed out.
6. **7-day hunt forecast**: each day's majors, moon, weather and a star rating.
7. Pull the screen down to refresh.

<p>
<img src="images/conditions.webp" width="200" alt="Hunt Conditions: 37 degrees, sunny, wind from SW at 6 mph, and today's legal light, sunrise and sunset">
<img src="images/conditions-solunar.webp" width="200" alt="Moon and solunar periods, and the hourly wind">
<img src="images/conditions-week.webp" width="200" alt="The 7-day hunt forecast with star ratings">
</p>

The weather is for the map's center. Sun, moon and solunar times are worked out on the phone, so they always work
offline. The last weather forecast is kept too. With no signal it shows with the time it was saved.

> Legal light uses the offset you set in *Settings* (30 minutes by default). Many states use different rules.
> These times are a guide only: **check your state's regulations** for legal hours and seasons.

---

## 17. Offline areas

Download an area before you go. It then works with no cell signal: map imagery, property lines, parcel IDs, public
land and elevation.

1. On the map, move to your hunting area.
2. Tap **Settings** on the toolbar, then **Offline maps** (the first row), then **Download a new area**.
3. Move and zoom the map so the area you want is inside the yellow frame.
4. Type a **name**, e.g. "Deer camp".
5. Pick the **Map detail**: **Standard**, **Detailed** or **Max detail**. More detail means sharper close-up maps and
   a bigger download.
6. Pick the **Basemaps** to save: Topo, Satellite, Shaded Relief. Satellite is the biggest.
7. Check the size estimate, then tap **Download**.

<p>
<img src="images/offline-empty.webp" width="200" alt="Offline Areas: no offline areas yet, and the Download a new area button">
<img src="images/offline-frame.webp" width="200" alt="Framing the area on the map: name Catoosa ridge, map detail Standard, basemap Topo, about 4.3 square kilometers, 17 tiles, Download">
<img src="images/offline-done.webp" width="200" alt="The finished offline area Catoosa ridge: 4 land records, 17 tiles, 0.4 MB, with refresh and delete buttons">
</p>

On the **Offline Areas** screen, each area has buttons to **pause** or **resume** a download, **refresh** a finished
one (get the latest data) and **delete** it. Tap an area to see it on the map.

**Save land data while browsing** (*Settings*, on by default) also keeps the land data for anything you look at
with signal.

**If it doesn't work**

- *"Too large — zoom in or lower the detail".* Make the frame smaller or pick less detail. Download the areas you
  hunt, not whole counties.
- *The download stopped.* Tap the play button to resume it once you have signal.
- *The web app runs low on space.* Big downloads use a lot of storage on older phones. Delete areas you don't need.

---

## 18. Trail-cam forecast

**This part is optional.** If you run a **CheapHunter Forecast** server for your trail cameras, Cheap Hunter can show
its forecast: the best 2-hour sits for each animal, an hour-by-hour week and the server's notes. To set up a server,
see the **[CheapHunter Forecast setup guide](https://github.com/ilikehamradio/CheapHunterForecast/blob/master/docs/setup-guide.md)**.
What the forecast means is explained in the
**[forecast user guide](https://github.com/ilikehamradio/CheapHunterForecast/blob/master/docs/user-guide.md)**.

### Pair the app with your server (or with a key someone sent you)

You pair with **your own server** using its admin pairing code, or with **someone else's server** using the read-only
share key they sent you. Both work the same way.

1. Tap **Forecast** on the toolbar (or **Settings**, then **Trail-cam forecast**).
2. Tap **Pair a server**.
3. Pick one of three ways:
   - **Scan QR code**: point the phone at the QR code: on your own server it's in the web control panel under
     Settings, "Pair CheapHunter (admin)"; for a share key, it's the QR code the person showed or sent you. Or tap
     **Read QR code from a photo** if you have a picture or screenshot of it.
   - **Paste the key someone sent you** (or your server's pairing text): copy the whole message, tap **Paste** in
     the box under "Or paste the key someone sent you", then **Pair**.
   - **Type the address and key**: tap **Enter by hand**, type the server address and the key, then tap **Pair**.

<p>
<img src="images/forecast-unpaired.webp" width="200" alt="Trail-cam forecast: No forecast server paired, and the Pair a server button">
<img src="images/forecast-pair.webp" width="200" alt="Forecast server screen: Someone sent you a share key? Your own server? Then Scan QR code and Read QR code from a photo">
<img src="images/forecast-paste.webp" width="200" alt="Pairing text pasted into the box under Or paste the key someone sent you, with Paste and Pair buttons">
</p>

<img src="images/forecast-manual.webp" width="200" alt="Enter by hand: a server address and a hidden key, with the Pair button">

A brand-new server first shows a **setup link**. Scan or paste it here and Cheap Hunter opens it in your browser
(https links only). Finish the setup there, then scan the pairing code the setup page shows at the end.

### The "unencrypted connection" question

Cheap Hunter always tries a secure **https://** connection first. If your server only answers over plain
**http://**, the app asks before it uses it. Nothing is sent with your key until you agree.

- **On your home network** (an address like `192.168.x.x` or `10.x.x.x`) you get one mild question. Tap **Use http**
  if that's your server.
- **Anywhere else** (an internet address or a host name) you get a strong warning in two steps, because over http
  anyone along the way can read your key. The safer fix is to set up https on the server: see its
  [reverse-proxy guide](https://github.com/ilikehamradio/CheapHunterForecast/blob/master/docs/reverse-proxy.md).

<p>
<img src="images/forecast-http-home.webp" width="200" alt="Use an unencrypted connection? 192.168.1.50 didn't answer over https, but it does over plain http. That's usually fine on your home network.">
<img src="images/forecast-http-strong-1.webp" width="200" alt="Unencrypted connection: not safe on the internet. A long warning, with Cancel and Continue">
<img src="images/forecast-http-strong-2.webp" width="200" alt="Send your key unencrypted? with Cancel and Use http anyway">
</p>

You're only asked once per address. Once the server has https, the app switches to it on its own. A server that has
worked over https is never used over plain http again.

### Read the forecast

1. Tap **Forecast** on the toolbar (once paired, it opens straight to the forecast).
2. If the server has several properties, tap one at the top, or **All properties**. With two or more cameras, tap a
   camera or **All cameras**.
3. Tap an animal, e.g. **Any deer**, **Buck** or **Turkey**.
4. **Best sits**: the best 2-hour windows this week, best first, with the chance of at least one visit.
5. Scroll down to **Next 7 days**: one row per day, one square per hour, from blue (quiet) to red (best). Hours that
   have passed are greyed out.
6. **Notes** has the server's notes. Pull down to refresh.

<p>
<img src="images/forecast.webp" width="260" alt="Trail-cam forecast: property and camera choices, animals, and Best sits for Any deer, with dates, times and percentages">
<img src="images/forecast-week.webp" width="260" alt="Next 7 days: a colored grid of hours for each day, Recent activity, Notes and the Server section">
</p>

> The forecast is a guess from your own camera history and the weather, not a promise. Shooting hours shown are
> approximate: **check your state's regulations**.

### Recent activity

1. On the forecast, tap **Recent activity**.
2. You see the last two weeks: sightings counted by animal, and the visits with their time and camera. It's text and
   counts only, never photos.

<img src="images/forecast-activity.webp" width="260" alt="Recent activity: a notice about state laws on sharing game sightings, sighting counts for the last 14 days, and visits with times and cameras">

Activity is fetched only when you open it or pull to refresh. It isn't saved on the phone. Admin keys always see it.
A share key only does if the server's owner allowed it.

> Some states restrict sharing recent game sightings or trail-camera data during hunting season. You're responsible
> for following your state's laws.

### Server status and Log a visit (admin key)

With the server's admin key you also get a **Server** section:

- **Photos up to**, **Forecast built** and the **Photo queue**, and each camera's photo count and last photo.
- **Log a visit**: tap it when you refill a feeder or check a camera. People at the spot change the odds, and the
  forecast takes that into account.
- **Share with someone**: make a read-only key for a hunting partner (see below).
- **Photos & storage**: the server's photo drive, SFTP inbox and SD card copies (see below).
- **Open web control panel**: opens your server's web page in the browser, for cameras, share keys and settings.

<img src="images/forecast-server.webp" width="260" alt="The Server section: photos up to today, forecast built today, photo queue, cameras with photo counts, Log a visit, and Open web control panel">

### Photos & storage (admin key)

If your forecast server keeps its photos on a drive plugged into it (for example a USB flash drive or hard drive on a
Raspberry Pi), the app shows how it's doing and follows photo copies as they happen.

1. On the forecast, scroll to the **Server** section and tap **Photos & storage**. (It's also under the **gear**
   at the top right.)
2. **Copying now** shows a copy in progress, live while the screen is open:
   - what it's doing, in plain words: *Copying photos from card CAM1…*, *Checking copies…*, *Done — safe to remove
     the card*, or *Failed:* and why;
   - a progress bar, files copied out of the total, how many were already on the drive (skipped), the speed and the
     time left.
   - **Stop copying** stops it (the app asks first). Photos already copied stay on the drive; the rest stay on the
     card or in the inbox, so you can copy them later.
3. **Recent copies** lists the last few, with how they ended.

<img src="images/storage.webp" width="260" alt="Photos & storage: copying photos from card CAM1, 41%, files 127 of 312, 4 already on the drive, 21.4 MB/s, about 2 min left, a Stop copying button, and recent copies">

Further down:

- **Drive**: the drive's name, a bar of the space used, and how much is free. A yellow note warns you when it's
  almost full.
- **SFTP inbox**: whether it's on, and the **Address**, **Port**, **User** and **Server fingerprint** to type into
  an SFTP app on your phone or computer. Tap the copy button next to each one. The password is the one set in the
  server's web control panel; the app never sees it. The first time you connect, check that your SFTP app shows the
  same fingerprint.
- **SD card import**: *On* (plug a camera's SD card into the server and its photos are copied to the drive on their
  own), *Off* (turn it on in the server's web control panel), or *Not available* with the reason (for example, the
  server can't see USB devices).

<img src="images/storage-drive.webp" width="260" alt="The Drive section with 712 GB free of 1.0 TB, the SFTP inbox with address, port, user and server fingerprint, each with a copy button, and SD card import turned on">

While a copy runs, the forecast shows a small **Importing photos** banner with how far along it is. Tap it to open
Photos & storage.

<img src="images/forecast-import-banner.webp" width="260" alt="The forecast screen with a green banner at the top: Importing photos: 41%">

Good to know:

- It's text and numbers only. The app never asks the server for photos and shows none.
- The app follows copies only while this screen (or the forecast) is open. It stops when you leave it or switch
  to another app, and picks up again when you come back. Nothing here is saved on the phone.
- *"Can't reach your server"*: check your signal, or that the server is on. The app keeps trying.
- *"Your server doesn't support this yet — update it"*: your forecast server is an older version. Update it, then
  open the screen again.
- Only the server's admin key sees this. A read-only share key never does.

### When you're out of signal or the server is down

The last forecast for each property and camera you looked at is kept on the phone. With no signal, or with the
server down, it still shows, with a yellow note saying when it was saved. The app tries again by itself when the
connection is back, or pull down to refresh.

<img src="images/forecast-offline.webp" width="260" alt="Offline: showing the forecast saved at 8:39 AM (just now). It won't update until you have signal or your server is back.">

### Check or change the pairing

Tap the **gear** at the top right of the forecast screen.

- **Server**, **Key** (Admin or Read-only share) and **Connection** show how you're connected.
- **Share with someone** (admin key): make a read-only key for someone else (see below).
- **Photos & storage** (admin key): the server's drive and photo copies (see above).
- **Re-check connection and key** tests it now.
- **Stop using http** switches to https if the server has it, or unpairs.
- **Unpair** forgets the server and deletes the saved forecast.

<img src="images/forecast-paired.webp" width="260" alt="Paired: server http://192.168.1.50, Admin key, connection not encrypted on the home network, Re-check connection and key, Stop using http, Unpair">

The key and the saved forecast stay on the phone and are **not** included in backups. A key the server no longer
accepts deletes the saved copy.

### Share the forecast with someone

With your server's **admin key** you can make a **read-only share key** for a hunting partner, right from the app.
It shows only what you pick: the forecast, and if you choose, recent activity, for the properties and cameras you
choose.

1. Tap **Forecast** on the toolbar, then the **gear** at the top right.
2. Tap **Share with someone**. (It's also in the **Server** section at the bottom of the forecast.)
3. Say who it's for, tick what they can see and which cameras, then tap **Make share key**.
4. The key is shown **once**: let them scan the QR code, or tap **Copy** or **Share** to send it through an app you
   pick. Nothing is sent by itself.
5. Your partner pairs with it the same way as above ("Someone sent you a share key?").

The same screen lists your keys. Tap one to change what it can see, to **revoke** it (it stops working right away
and stays in the list, greyed, with **Restore** and **Delete**), or, if they lost it, **Make a new key**: same name
and access, shown once like a new key, and the old one stops working at once.

<img src="images/forecast-share.webp" width="260" alt="Share with someone: who it is for, Forecast on and Activity off, all cameras or only the ones you pick, and the Make share key button">

> Some states restrict sharing recent game sightings or trail-camera data during hunting season. Turning on
> **Activity** for a share key shows that notice and asks first. You're responsible for following your state's laws.

For the full step-by-step with pictures, from the app and from the server's web page, see
**[Share keys in the forecast user guide](https://github.com/ilikehamradio/CheapHunterForecast/blob/master/docs/user-guide.md#share-keys)**
(including [making a key in the app](https://github.com/ilikehamradio/CheapHunterForecast/blob/master/docs/user-guide.md#make-a-key-in-the-cheaphunter-app)
and [what the person you share with does](https://github.com/ilikehamradio/CheapHunterForecast/blob/master/docs/user-guide.md#for-the-person-you-share-with)),
and **[Share with someone](https://github.com/ilikehamradio/CheapHunterForecast/blob/master/docs/setup-guide.md#6-share-with-someone-optional)**
in the setup guide.

**If it doesn't work**

- *"Couldn't reach the server".* Check your signal. If you're away from home and the server is only on your home
  network, it can't be reached from outside. The saved forecast still shows.
- *"Pair again".* The key was changed or removed on the server. Get a new pairing code and pair again.
- *The web app can't connect but the phone app can.* The server must allow the web app (CORS). See the server's
  setup guide.

---

## 19. Back up, restore and export

Your spots, photos, tracks, areas, landowner contacts, permission documents and settings live **only on your
phone**. Back them up now and then.

### Back up

1. Tap **Settings**, then **Back up my data**.
2. Type a password to encrypt the backup, or leave it blank for none. **A forgotten password can't be recovered.**
3. Tap **Back up**.
4. Pick where to save or send the file: Drive, iCloud, email, a messaging app…

<p>
<img src="images/settings-your-data.webp" width="260" alt="Your data: Back up my data, Restore from a backup, a note about automatic backup, and Export spots, tracks and areas (GPX)">
<img src="images/backup-password.webp" width="260" alt="Password (optional): leave blank for no password. A forgotten password can't be recovered.">
</p>

### Restore (also to move to a new phone)

1. Get the backup file onto the phone.
2. Tap **Settings → Restore from a backup** and pick the file.
3. If it has a password, type it and tap **Unlock**.
4. Check what's in it, then tap **Restore**.

<p>
<img src="images/backup-restore-confirm.webp" width="260" alt="Restore this backup? Made 11/16/2026: 9 spots, 1 track, 1 drawn shape. It's merged with what's on this phone.">
<img src="images/backup-restored.webp" width="260" alt="Backup restored: 9 spots, 1 track, 1 drawn shape">
</p>

A restore **merges**: items in the backup replace the same items on the phone, and nothing else is deleted. It works
between the Android app and the web app (iPhone or Android) both ways.

### Automatic backup (Android app only)

1. In **Settings**, switch on **Automatic backup**.
2. Choose one file, on the phone or in a storage app (Proton Drive, Google Drive, Dropbox…).
3. If you like, tap **Password** to encrypt it.

The app backs up only after you change something. **Back up now** runs it right away. The web app can't do this:
browsers don't let web apps save files on their own.

### Export to GPX

Tap **Settings → Export spots, tracks & areas (GPX)** to get a file for other map apps and GPS units. A harvest or
sighting carries its game in the description. Harvest details are left out.

---

## 20. Settings

Tap **Settings** on the toolbar.

<img src="images/settings.webp" width="260" alt="Settings and Tools: Hunt tools (Offline maps, Landowner contacts, Spots, Tracks, Areas and lines, Hunt conditions, Trail-cam forecast) and Your data">

- **Hunt tools**: **Offline maps** (download areas for no-signal use, see [Offline areas](#17-offline-areas)), then
  shortcuts to landowner contacts, spots, tracks, areas and lines, hunt conditions and the trail-cam forecast.
- **Your data**: backup, restore, automatic backup and GPX export (see section 19).

### Units & display

<img src="images/settings-units.webp" width="260" alt="Units and display: appearance System, Light or Dark; Imperial or Metric; Decimal, Deg Min Sec or MGRS; legal shooting light 0, 15, 30 or 45 minutes; scent cone length">

1. **Appearance**: **System** follows your phone, or pick **Light** or **Dark**.
2. **Units**: **Imperial** (feet, miles, acres) or **Metric**.
3. **Coordinates**: **Decimal** (36.08000, -84.86400), **Deg Min Sec** or **MGRS**.
4. **Legal shooting light**: minutes before sunrise and after sunset (0, 15, 30 or 45). Set it to your state's
   rule.
5. **Scent cone length**: how far the scent cone reaches.

### Data and Legal

<img src="images/settings-data-legal.webp" width="260" alt="Legal: Disclaimer &amp; terms, Privacy, Open-source licenses; and Support the project: an optional tip on Ko-fi, free forever">

- **Data sources**: see section 21.
- **Save land data while browsing**: keeps land data for areas you look at with signal.
- **Stored land records**: how many parcels and public-land units are on the phone.
- **Clear browsing cache**: frees space. Your downloaded offline areas are kept.
- **Delete all offline map tiles**: frees the most space. You'll need signal (or new downloads) for maps.
- **Legal**: the disclaimer, privacy and open-source licenses (section 22).

### Support the project

Below **Legal**, **Support the project** opens the optional tip page (Ko-fi) in your browser. Like CheapHunter?
It's free and always will be. If it helped you, tip whatever it was worth to you. It keeps the updates coming. ☕
Tips are optional, aren't tax-deductible, and don't buy support or features. The software stays as is under the GPL.
The app has no in-app payment and loads nothing from Ko-fi.

---

## 21. Data sources and adding your county

1. Tap **Settings → Data sources** (or **Layers → Manage data sources**).
2. **Built-in sources** lists the statewide layers and PAD-US public land. Use a switch to turn a source off. Tap a
   source to delete the data it has stored.

<img src="images/land-data-sources.webp" width="260" alt="Data Sources: built-in sources such as PAD-US Public Lands, North Carolina, Texas, Florida, Arkansas, New Jersey (property lines only), Wisconsin and Montana">

### Add your county

If your state isn't built in, most counties publish a free public parcel layer.

1. On a computer or phone browser, search for **"[your county] GIS parcels FeatureServer"**.
2. Copy the layer's address. It ends in `…/FeatureServer/0` or `…/MapServer/` and a number.
3. In **Your county sources**, paste it into the box and tap **Add county parcel layer**.
4. The app finds the acreage and parcel-ID fields by itself. It keeps only the lines, acres and parcel IDs.

<img src="images/land-add-county.webp" width="260" alt="Your county sources: a box for the layer address and the Add county parcel layer button">

**If it doesn't work**

- *"That layer is not a polygon (parcel) layer" or "Could not add source".* Make sure the address is a single layer (it ends in a number), not the
  whole service. Try the county GIS office's site for the right one.

---

## 22. Privacy, licenses and the disclaimer

Tap **Settings**, then under **Legal**:

- **Privacy**: what leaves your phone and why. Cheap Hunter has no accounts, no ads, no analytics and no server of
  its own. It only asks public services for map tiles, land data, weather and place searches, and talks to your own
  forecast server if you pair one.
- **Open-source licenses**: the libraries, fonts and data credits.
- **Disclaimer & terms**: the notice from the first start.

<p>
<img src="images/privacy.webp" width="200" alt="Privacy: Cheap Hunter has no accounts, ads, analytics or server of its own, and a list of the public services it asks for data">
<img src="images/licenses.webp" width="200" alt="Open-source licenses: the app's license and data credits for USGS, Nominatim, the National Weather Service and the state land data">
<img src="images/disclaimer.webp" width="200" alt="Disclaimer and terms: provided as-is, with no warranty; land information may be wrong">
</p>

The app never stores or shows owner information from land records. The owner's name is only on the county's or
state's own site, opened by the official-record button. What you type into the permission tracker stays on your
phone.

---

## 23. Quick fixes

| Problem | Try this |
|---|---|
| Blank map, no signal | Download the area beforehand (section 17). |
| No property lines | Turn on **Property lines** under Layers. Zoom in. Your state may need your county added (section 21). |
| Blue dot missing | Allow location for the app (or your browser, for the web app). Step outside. |
| GPS pill says Poor or No fix | Stand still for a minute, hold the phone up, or step into an opening. Heavy timber and hollows block GPS. |
| Compass doesn't turn (iPhone) | Tap the locate button once and allow Motion & Orientation. |
| Track stopped (web app) | Browsers stop GPS when the screen locks. Keep the screen on, or use the Android app. |
| Weather says "unavailable offline" | It needs signal once. Sun and moon times still work. |
| Forecast says the server can't be reached | Check your signal. The saved forecast still shows. A home-only server can't be reached away from home. |
| Lost everything on a new phone | Restore your last backup (section 19). Back up often. |

Still stuck? Open an issue on the project's GitHub page and say what you tapped and what you saw. Don't include your
coordinates or anything personal.

---

*Cheap Hunter is an independent project, not affiliated with or endorsed by USGS, the National Weather Service,
OpenStreetMap, TWRA or any state or county agency. Everything is provided as-is, with no guarantee of accuracy.
This guide is not legal advice. Know and follow your state's trespass, hunting and privacy laws.*
