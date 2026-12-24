---
title: Add your county's property lines
summary: If your state isn't built in, paste your county's public parcel layer address under Settings, Data sources, Your county sources.
keywords: add county, custom source, featureserver, mapserver, arcgis, county gis, parcels
synonyms: my state has no property lines, no lines in my county, add a county layer, county parcel layer, missing state
section: Land and property lines
order: 60
image: land-add-county.webp
disclaimers: owner-data, not-survey
---
Most counties publish a free public parcel layer.

1. In a browser, search for **"[your county] GIS parcels FeatureServer"**.
2. Copy the layer's address. It ends in `…/FeatureServer/0` or `…/MapServer/` and a number.
3. In Cheap Hunter tap **Settings → Data sources**. **Your county sources** is at the top.
4. Paste the address and tap **Add county parcel layer**.

![Your county sources: a box for the layer address and the Add county parcel layer button](../images/land-add-county.webp)

The app finds the acreage and parcel-ID fields by itself and keeps only lines, acres and parcel IDs. Never owner
information.

<details>
<summary>More detail</summary>

*"That layer is not a polygon (parcel) layer" or "Could not add source".* Make sure the address is a single layer
(it ends in a number), not the whole service. The county GIS office's website usually links the right one.
</details>
