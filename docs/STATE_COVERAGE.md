# Land-ownership coverage by state

Surveyed **December 2026** with `scripts/dev/survey-states.mjs` (ArcGIS Online catalog, with probe points spread across each state) plus manual checks of state GIS servers. Every source listed as **built-in** passes the live contract tests (`npm run test:live`).

**The short answer:** not all 50. Only some states publish a free statewide parcel layer that includes owner names. Everywhere else, parcels with owners are published county by county, and those can be added in the app under *Settings → Data sources*.

PAD-US public land (federal, state and local) covers **all 50 states**.

## South (to the Mason-Dixon line)

| State | Status | Owner name | Owner mailing address | Source |
|---|---|---|---|---|
| Texas | ✅ Built-in | Yes | Yes | TxGIO StratMap (via `identify`; `query` is disabled) |
| Florida | ✅ Built-in | Yes | Yes | FL Dept. of Revenue |
| North Carolina | ✅ Built-in | Yes | Yes | NC OneMap |
| West Virginia | ✅ Built-in | Yes | Yes | WV GIS Technical Center |
| Mississippi | ✅ Built-in | Yes | Yes | County assessors via the MDEQ statewide compilation (2022). Hosted by the state's contractor, not a .gov server |
| Tennessee | ✅ Built-in (86 of 95 counties) | Yes | Via the parcel's TPAD record link | TN Comptroller / OIR, plus TWRA WMAs |
| Arkansas | ✅ Built-in | Yes | No (not published) | Arkansas GIS Office |
| Virginia | ⚠️ Statewide boundaries only | No | No | VGIN publishes geometry and parcel IDs only. Owners are county-by-county |
| Delaware | ⚠️ Statewide boundaries only | No | No | FirstMap `DE_StateParcels` (PIN, acres, county) |
| Maryland | ⏳ Exists, server down at survey time | Yes (SDAT) | Yes (SDAT) | `geodata.md.gov` returned a maintenance page. Recheck |
| District of Columbia | Available, not added | Yes | — | DC OCTO (no hunting) |
| Kentucky | ❌ County only | — | — | No statewide layer. Each county PVA publishes its own |
| Georgia | ❌ County only | — | — | No statewide public layer |
| South Carolina | ❌ County only | — | — | No statewide public layer |
| Alabama | ❌ County only | — | — | No statewide public layer |
| Louisiana | ❌ Parish only | — | — | No statewide public layer |
| Oklahoma | ❌ County only | — | — | No statewide public layer |

So 7 of the 17 southern states, plus DC, have built-in owner data. For the county-only states (KY, GA, SC, AL, LA, OK, and owners in VA and DE), paste the county's ArcGIS parcel layer URL into *Settings → Data sources*. The app auto-detects the owner, mailing address and acreage fields.

## Rest of the country

| Status | States |
|---|---|
| ✅ Built-in, owner + mailing | Colorado (participating counties; links to the county assessor record), Connecticut, Massachusetts, Montana, Vermont, Wisconsin |
| ✅ Built-in, owner redacted | New Jersey (Daniel's Law): boundaries, values, owner mailing street |
| ⏳ Exists, server down at survey time | New York (`NYS_Tax_Parcels_Public`, owners for participating counties) |
| ⚠️ Statewide boundaries without owner names | Indiana, Iowa (2017), Minnesota (open subset), North Dakota, New Hampshire, Ohio (ODNR), Rhode Island, Washington |
| ❌ No free statewide layer with owners found | Alaska, Arizona, California, Hawaii, Idaho, Illinois, Kansas, Maine, Michigan, Missouri, Nebraska, Nevada, New Mexico, Oregon, Pennsylvania, South Dakota, Utah, Wyoming |

"Not found" means not found in the ArcGIS Online catalog or on the state GIS servers checked. It doesn't prove no layer exists. The survey misses services that aren't catalogued; it originally missed Florida, Texas and West Virginia, which were confirmed by hand.

## Data caveats

- Contact info in public records is the owner's **name and mailing address**. Phone numbers and emails aren't part of land records.
- Some layers lag the county by a year or more (Mississippi is 2022), and county participation varies (Colorado, Tennessee, New York).
- False positives the survey rejected: a private pipeline-corridor layer (`Sabal_1000ft_parcels2026`) that matched AL/GA/MS, and single-county layers whose extents matched NM, NV and SD.

## Re-running

```bash
node scripts/dev/survey-states.mjs              # all states, JSON lines on stdout
node scripts/dev/survey-states.mjs KY GA SC     # specific states
npm run test:live                               # verify every built-in source still works
```
