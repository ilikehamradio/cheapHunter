# Parcel coverage by state

Surveyed **December 2026** (rechecked 2026-12-13) with `scripts/dev/survey-states.mjs` (ArcGIS Online catalog, with probe points spread across each state) plus manual checks of state GIS servers. Every source listed as **built-in** passes the live contract tests (`npm run test:live`).

**The short answer:** not all 50. 27 states have a free statewide parcel layer built into the app.
Elsewhere, parcels are published county by county, and those can be added in the app under *Settings → Data sources*.

The app keeps **property lines only** for private land, from every source (built-in or added): geometry, acres,
parcel ID, county and the source's own record link. Owner names, addresses, values and other record fields are never
requested, stored or shown (Texas is the one exception to "requested", see below). New Jersey keeps lines and acres only, without parcel IDs (Daniel's Law). The
official record button in the app opens the county's or state's own site.

**Texas note:** TxGIO disables `query` on the StratMap parcel service, so the app uses `identify`, which can't limit
the fields returned. Whole records arrive, owner fields included; `normalize()` discards everything but the parcel
ID, county and acres in memory, before anything is stored or shown. Public wording therefore says the app never
*keeps or shows* owner information, not that it never downloads it.

PAD-US public land (federal, state and local) covers **all 50 states**.

Every one of these layers is assessor-grade tax-map data: lines are approximate, **not a legal survey**, and can be
out of date or wrong. Public-land coverage says who owns or manages land, not whether hunting or entry is allowed:
check your state's regulations and the managing agency. See [Disclaimers and safety notes](disclaimers.md).

## South (to the Mason-Dixon line)

| State | Status | Source and terms |
|---|---|---|
| Texas | ✅ Built-in | TxGIO StratMap (via `identify`; `query` is disabled) |
| Florida | ✅ Built-in | FL Dept. of Revenue |
| North Carolina | ✅ Built-in | NC OneMap |
| West Virginia | ✅ Built-in | WV GIS Technical Center |
| Mississippi | ✅ Built-in | County assessors via the MDEQ statewide compilation (2022), hosted by the state's contractor. MARIS's disclaimer for this dataset (Oct. 2026) says "There are no restrictions on the use of this data distributed by MARIS"; MARIS also serves a 2024 edition (`gis.mississippi.edu/.../MS_Parcels_August_2024`, no pagination) |
| Tennessee | ✅ Built-in (86 of 95 counties) | TN Comptroller / OIR, with a link to each parcel's TPAD record (opened in the browser only; TPAD turns away automated clients), plus TWRA WMAs |
| Arkansas | ✅ Built-in | Arkansas GIS Office |
| Maryland | ✅ Built-in | MD Dept. of Planning (`mdgeodata.md.gov`; the old `geodata.md.gov` host is retired), with a link to the parcel's SDAT record |
| Virginia | ✅ Built-in | VGIN (geometry and parcel IDs) |
| Delaware | ✅ Built-in | FirstMap `DE_StateParcels` (PIN, acres, county) |
| District of Columbia | Available, not added | DC OCTO (no hunting) |
| Kentucky | ❌ County only | No statewide layer. Each county PVA publishes its own |
| Georgia | ❌ County only | No statewide public layer |
| South Carolina | ❌ County only | No statewide public layer |
| Alabama | ❌ County only | No statewide public layer |
| Louisiana | ❌ Parish only | No statewide public layer |
| Oklahoma | ❌ County only | No statewide public layer |

So 10 of the 17 southern states have built-in parcel lines. For the county-only states (KY, GA, SC, AL, LA, OK), paste
the county's ArcGIS parcel layer URL into *Settings → Data sources*. The app auto-detects the acreage and parcel-ID
fields and keeps nothing else.

## Rest of the country

| Status | States |
|---|---|
| ✅ Built-in | Colorado (participating counties), Connecticut, Hawaii (qPublic record link), Idaho (13 of 44 counties), Indiana, Maine (organized towns), Massachusetts, Minnesota (60 of 87 counties), Montana, New Hampshire, New Jersey (lines and acres only, no parcel IDs: Daniel's Law), New York (participating counties), North Dakota, Ohio (all 88 counties, 2023 compilation; county auditor link), Vermont, Washington (county assessor link), Wisconsin |
| ⚠️ Statewide layer not added | California (CAL FIRE layer: redistribution rights unconfirmed, see the terms table), Iowa (2017), Rhode Island (no statewide parcels; the state layer only lists each town's GIS contacts), Utah (published per county by UGRC) |
| ❌ No free statewide layer found | Alaska, Arizona, Illinois, Kansas, Michigan, Missouri, Nebraska, Nevada, New Mexico, Oregon, Pennsylvania, South Dakota, Wyoming |

In total, **27 states** have built-in parcel lines: AR, CO, CT, DE, FL, HI, ID, IN, MA, MD, ME, MN, MS, MT, NC, ND,
NH, NJ, NY, OH, TN, TX, VA, VT, WA, WI, WV.

"Not found" means not found in the ArcGIS Online catalog or on the state GIS servers checked. It doesn't prove no layer exists. The survey misses services that aren't catalogued; it originally missed Florida, Texas and West Virginia, which were confirmed by hand.

## Data source terms

Checked 2026-12-13 from each service's `?f=json` (`copyrightText`, description), its ArcGIS item (`licenseInfo`,
`accessInformation`) and the publisher's data pages. The app takes only lines, acres, parcel ID, county and the
record link, caches them on the phone, credits the source on the licenses screen and is free. None of the terms
below forbid that. Most are warranty disclaimers with no license grant; "no license stated" means the data is
published free to the public with no stated restriction.

**Non-commercial, with an optional tip jar.** Cheap Hunter is free and always will be: no ads, no subscriptions or
paid tiers, no in-app payment, and nothing is sold (not the app, its features, support or any data). The only money
link is an optional tip jar (<https://ko-fi.com/cheaphunter>, from *Settings → Support the project*, the README and
the repo's `FUNDING.yml`); it opens in the system browser and the app loads nothing from it. Tips are optional,
aren't tax-deductible and don't buy support or features. Terms here that limit commercial use or resale (TN, CO,
NC) are about selling the data or the service, which this doesn't do. For the paired forecast server's weather,
Open-Meteo's terms list it among non-commercial uses: "Voluntary donations, including contributions through a tip
jar, are permitted." (<https://open-meteo.com/en/terms>, checked 2026-12-21.)

| Source | Publisher | Terms found | Credit asked for |
|---|---|---|---|
| PAD-US | USGS Gap Analysis Project | Public domain (item description). [Overview](https://www.usgs.gov/programs/gap-analysis-project/science/pad-us-data-overview) | Citation: "U.S. Geological Survey (USGS) Gap Analysis Project (GAP), 2025, Protected Areas Database of the United States (PAD-US) 4.1", doi.org/10.5066/P96WBCHS |
| NC | NC CGIA (NC OneMap) | "Free and unrestricted use policy"; no release agreement needed; "any sale of this data must not violate applicable state laws" (G.S. 132-10 bars resale of county GIS data). [Terms](https://www.nconemap.gov/pages/terms) | NC OneMap, NC Dept. of Information Technology, GDAC, CGIA; NC counties |
| TX | TxGIO (TWDB) | No license on the parcel layer; free statewide download, "as-is" from appraisal districts. StratMap products are public domain, but the parcels come from districts and their vendors. [Land parcels](https://geographic.texas.gov/stratmap/land-parcels.html) | Texas Geographic Information Office, various counties, various vendors |
| FL | FL Dept. of Revenue (hosted by FL GIO) | Disclaimer only; data owned by each county property appraiser; counties redact Ch. 119 confidential records. [Item](https://www.arcgis.com/home/item.html?id=efa909d6b1c841d298b0a649e7f71cf2) | Florida's county property appraisers, FL DOR Property Tax Oversight |
| AR | Arkansas GIS Office | Disclaimer only (not a legal boundary, Ark. Code 15-21-504). [Product page](https://gis.arkansas.gov/product/parcel-polygon-county-assessor-mapping-program-polygon/) | none stated |
| NJ | NJ OIT Office of GIS | Disclaimer; "acknowledgement of NJOGIS is requested"; asks apps using its services to join the NJGF listserv for change notices. [Item](https://www.arcgis.com/home/item.html?id=533599bbfbaa4748bf39faf1375a8a9c) | NJ Office of Information Technology, Office of GIS (NJOGIS) |
| WI | WI DOA (WLIP) / State Cartographer's Office | "Free for public consumption"; feedback form requested. [SCO parcels](https://www.sco.wisc.edu/parcels/data/) | Wisconsin State Cartographer's Office and Wisconsin Land Information Program (DOA) |
| MT | Montana State Library | Disclaimer; MCA 2-6-1017 bars use as a mailing list (no owner data here). Service is published for offline use. [Item](https://www.arcgis.com/home/item.html?id=f161a98b347b4cf29d371a6d7697912a) | Montana State Library, MT Dept. of Revenue and five counties (copyrightText) |
| VT | VCGI | VT Open Geodata Policy: free, no login; disclaimer only. [Metadata](https://maps.vcgi.vermont.gov/gisdata/metadata/CadastralParcels_VTPARCELS.htm) | Vermont municipalities (copyrightText) |
| WV | WV GIS Technical Center / WV Property Tax Division | Tax maps free to download under SB 588 (2017); "as is" disclaimer; no license text found. [Property Viewer](https://www.mapwv.gov/parcel/) | WV county assessors, WV Property Tax Division, WVGISTC |
| MS | MDEQ compilation (MARIS) | No restrictions (see table above) | county assessors, MDEQ |
| CO | Colorado OIT GIS | "Resale of this data is strictly forbidden. Commercial use … allowed so long as the State of Colorado is attributed." All counties are flagged `sharing = Public`. [Service](https://gis.colorado.gov/public/rest/services/Address_and_Parcel/Colorado_Public_Parcels/FeatureServer) | "State of Colorado Public parcels were accessed on [DATE] from https://gis.colorado.gov/public/rest/services/Address_and_Parcel" |
| CT | CT GIS Office (OPM) | CC0. [Item](https://www.arcgis.com/home/item.html?id=82a733423a244c43a9d4bf552954cea9) | none required |
| MA | MassGIS (EOTSS) | Public record; "may be freely redistributed and integrated into commercial products". [MassGIS data](https://www.mass.gov/info-details/learn-about-massgis-data) | "Bureau of Geographic Information (MassGIS), Commonwealth of Massachusetts, Executive Office of Technology Services and Security" (requested) |
| TN | TN Comptroller, Division of Property Assessments (via OIR) | "Intended for public use"; "This service is not intended for commercial use. For commercial purposes, … download the data" from the Comptroller. Fine while the app is free. TPAD is opened in the browser only. [Item](https://www.arcgis.com/home/item.html?id=e356f1a241844d6f9025f2fa4e977df3) | TN Comptroller of the Treasury, Division of Property Assessments |
| TWRA | TN Wildlife Resources Agency | Disclaimer only; "public resource of general information". [Item](https://www.arcgis.com/home/item.html?id=02f2bb3f231c413bba6eb0343240dd72) | none stated |
| NY | NYS ITS Geospatial Services / ORPTS | Disclaimer; only counties that allowed public redistribution are in the layer. [Item](https://www.arcgis.com/home/item.html?id=8af5cef967f8474a9f262684b8908737) | Contributing counties, NYS ITS Geospatial Services, NYS DTF ORPTS |
| OH | Ohio DAS OGRIP (rehosted by ODNR) | "Available for public use at the user's own risk". [Item](https://www.arcgis.com/home/item.html?id=26ab5fad8d5d4258a7492a14de83bc0e) | OGRIP; county agencies |
| MN | MnGeo | "The right to use it for any purpose"; redistributors supply their own disclaimers. [Disclaimer](https://mn.gov/mngeo/gis-data-and-maps/disclaimer.jsp) | none required |
| ID | Idaho ITS (county-owned data) | Use means agreeing to the terms: disclaimer, and Idaho Code 74-120 (no use as a mailing or phone list; no owner data here). [Item](https://www.arcgis.com/home/item.html?id=65a3f7c6d4ca404ba6ab677913953b35) | the 13 participating counties |
| MD | MD Dept. of Planning (MD iMAP) | "The Data can be freely distributed as long as the metadata entry is not modified"; derived data "must acknowledge the State of Maryland". [Item](https://www.arcgis.com/home/item.html?id=b33e5f03d50844b8819a4046ecfe0d97) | State of Maryland (MD iMAP, MDP, SDAT) |
| VA | VGIN (VDEM) | VGIN's parcel downloads are CC0; layer disclaimer only. (VDOT's copy of the item adds "for … official business" wording, which is VDOT's.) [Item](https://www.arcgis.com/home/item.html?id=29627d7c051a47dc8ce71b4484531ab3) | none required |
| DE | Delaware FirstMap (DTI) | "As is" disclaimer covering "downloading, modifying, sharing, distributing, or using"; no restriction. [Item](https://www.arcgis.com/home/item.html?id=35154346e73748ef915d863651839ccc) | New Castle, Kent and Sussex counties |
| IN | Indiana Geographic Information Office | Disclaimer; citation "requested, but not required". [Item](https://www.arcgis.com/home/item.html?id=ce78e8017fcb479c81a06a6255cfcfa6) | Indiana GIS Data Harvest Program / IGIO |
| ND | ND GIS Hub (NDIT) | CC0 1.0; credit encouraged. [Item](https://www.arcgis.com/home/item.html?id=ac6da1176038457db16e8debe3f1abaf) | none required |
| NH | NH GRANIT (UNH) for NH Dept. of Revenue Administration | Disclaimer only; "data are owned and managed by NH DRA". Older metadata said "Licensed by the NH DRA"; no current license text found. [Item](https://www.arcgis.com/home/item.html?id=46ef5d95fd1848498d8bfb95b1010a34) | NH DRA (Axiomatic compiled) |
| WA | WaTech, WA Geoportal | Disclaimer only; "available as a convenience to the public". Older Parcels 2025/2026 pages said "some of the counties restrict the use of parcels for State of Washington business only"; the current item doesn't. [Item](https://www.arcgis.com/home/item.html?id=2b603a599a0842a3b2284c04c8927f35) | WaTech; Washington State counties |
| CA | CAL FIRE | No license or terms on the item. Its description calls it "a licensed statewide resource assembled from county parcel sources", and it has a `PARCEL_DMP_ID` field (Digital Map Products, now LightBox, a commercial vendor). Redistribution rights unconfirmed: ask CAL FIRE (its.gis@fire.ca.gov). [Item](https://www.arcgis.com/home/item.html?id=2061fbc963464c5198ec064100802624) | unknown **Not built in for now:** removed until CAL FIRE (its.gis@fire.ca.gov) confirms the layer may be cached and redistributed. Phones that saved it erase it on update. |
| HI | Hawaii Statewide GIS Program (OPSD) | "Public domain"; disclaimer. [Item](https://www.arcgis.com/home/item.html?id=579b8dcb7a8e44c1af201e1b3cdf655f) | counties of Hawaii, Honolulu, Kauai, Maui; Hawaii Statewide GIS Program |
| ME | Maine Office of GIS / GeoLibrary | "Free to use by private and commercial entities with appropriate attribution". [Item](https://www.arcgis.com/home/item.html?id=346131b710a645ffb624f448a9cba6d4) | "Maine Office of GIS" (required) |

## Data caveats

- Some layers lag the county by a year or more (Mississippi is 2022, Ohio 2023), and county participation varies (Colorado, Idaho, Minnesota, New York, Tennessee).
- Boundaries are assessor-grade, not surveys.
- False positives the survey rejected: a private pipeline-corridor layer (`Sabal_1000ft_parcels2026`) that matched AL/GA/MS, and single-county layers whose extents matched NM, NV and SD.

## Re-running

```bash
node scripts/dev/survey-states.mjs              # all states, JSON lines on stdout
node scripts/dev/survey-states.mjs KY GA SC     # specific states
npm run test:live                               # verify every built-in source still works
```
