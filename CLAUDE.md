# Cheap Hunter: rules for Claude

## Legal review before every push

Before any `git push` (or anything else that publishes: a release, a tag, the web app deploy), do a full legal
review of what is about to go out. **Push only if the overall legal risk is low.** If anything is medium or
high, don't push: list each issue (what, which law or license, how risky, the fix) and wait for the user.
State the outcome in your reply either way, e.g. "Legal review: low risk, pushed" plus anything notable.

Review the changes being pushed, and the app as a whole wherever those changes touch it:

1. **No owner data** (`src/lib/sources.ts`, `src/lib/landData.ts`, `purgePrivateData` in `src/lib/db.ts`):
   - Nothing about private owners (names, mailing or site addresses, values, legal descriptions, sale data or any
     other record attribute) may be requested from a server, stored, shown, exported, backed up, shared, labeled on
     the map or searched, for built-in or user-added layers. A private parcel keeps only geometry, acres, parcel ID,
     county and the source's own record link.
     Exception: services that can't limit fields (Texas identify) may return whole records; everything but the
     allowed fields must be discarded in `normalize()` before storage, and public wording must say "keeps", not
     "downloads".
   - New Jersey (Daniel's Law, P.L.2020, c.125; strict liability since the NJ Supreme Court's Aug. 2026 ruling):
     lines and acres only, from any layer, including user-added ones.
   - Owner info is reachable only through a link that opens an official county or state record site (some run by
     the office's vendor) in the user's browser.
   - Any update must erase data the current rules forbid from phones that already have it (`purgePrivateData`
     runs at start-up and after restoring a backup). Add to it when a rule tightens.
   - A new state or source: check for protected-person address laws and whether the parcel ID or record link
     itself could expose a protected person (as in NJ).
   - Never add bulk export, mail merge or other mailing features for people.
2. **Data source terms.** Every new or changed source: who publishes it, its license or terms of use (look for
   them; record what you find in docs/STATE_COVERAGE.md), required attribution (`attribution` field and the
   licenses screen), and whether offline caching and redistribution are allowed. No scraping of sites that turn
   away automated clients (e.g. TPAD): open them in the browser instead.
3. **Third-party sites and lookups.** Only official government sites (`src/lib/govLinks.ts` and sources' record
   links): no people-search sites or commercial data aggregators. Links only open the user's browser; nothing is
   scraped, fetched in the background or stored server-side. Keep the wording in `src/lib/legal.ts` accurate and
   bump `DISCLAIMER_VERSION` when the disclaimer changes materially.
4. **Open-source licenses.** New JavaScript dependencies are picked up by `rollup-plugin-license`
   (`third-party-licenses.txt`); confirm the build lists them with license text. New native libraries
   (Capacitor plugins, Android/iOS dependencies), fonts or other unbundled files must be added by hand to
   `public/licenses-extra.txt`. Licenses must be compatible with the app's GPL-3.0-or-later.
5. **Map and service usage policies.** Basemap tiles must allow offline caching (USGS is public domain; most
   commercial tiles are not). Nominatim results must credit OpenStreetMap. Respect rate limits and send an
   identifying User-Agent where the service asks for one.
6. **Location and personal data.** Keep the privacy statement (`PrivacyPage.vue`, README) accurate when a new
   service is contacted. Nothing about the user leaves the device except the requests the features
   need (map tiles, land data, weather, place search, resolving a shared Google Maps short link). No analytics, accounts or server-side
   storage without a privacy review (CCPA and other state privacy laws, COPPA).
7. **Hunting-specific laws.** Features must not transmit live game locations or trail-camera images to other
   people (banned in several states), or present legal shooting hours, seasons or access as authoritative. The owner
   sending their own photos to their own server (e.g. Upload photos) is fine: never to anyone else and never live.
   Sharing images or sightings with others needs a deliberate, documented, opt-in feature that passed a legal review. Keep the "check your
   state's regulations" notes.
8. **Impersonation and trademarks.** No other company's or agency's name, logo or branding presented as the
   app's own, and no claim of endorsement.

"Low risk" means every item above either doesn't apply or is handled. When unsure, treat it as not low and ask.

## Clean up what you start

If you (or an agent you started) launched the Android emulator, a dev server (Vite, `npm run dev`/`preview`) or another
long-running process for a task, shut it down when that task is done: `adb emu kill`, stop the server, and remove adb
forwards you added (`adb forward --remove-all`, `adb reverse --remove-all`). Leave alone anything the user started.

## Settings mirroring

Admin settings for the forecast server (photo source, cloud sign-in, folders, storage, backup and merge, detection models, Teach, location, animals, Advanced) live only in the server's own Settings. This app opens them signed in and doesn't rebuild them. Field-use settings and features (camera spots, the forecast view, logging a visit, share links) must stay mirrored: if one is added to or removed from the server (web app or API), update this app to match, and vice versa.

## Other standing rules

- Sanity checks include a UX-gap pass with realistic, clustered data:
  - clutter (stacked spots a few meters apart, overlapping cones, labels or markers, long names, empty states);
  - selection and focus (a picked item is clearly shown, unrelated items are quieted, and an obvious ✕ Close returns to
    the full view);
  - no dead ends (every view of an item reaches its popular actions and Edit; Android back closes overlays first);
  - no blocking UI (nothing covers the nav or buttons, no tap-away to dismiss, no taps falling through to the map);
  - ambiguous taps on overlapping targets get a chooser.

  List any gaps found in the report.
