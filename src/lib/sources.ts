/**
 * Registry of public government GIS layers Cheap Hunter can pull from.
 *
 * Every entry is an ArcGIS REST layer (FeatureServer/MapServer) that supports
 * `query` with `f=geojson` and pagination. The field map normalizes each
 * state's schema into the common parcel shape used by the app.
 *
 * Users can add their own county/state layer from the Data Sources screen;
 * those are stored in the `custom_sources` table and merged in at runtime.
 */

export type Bbox = [west: number, south: number, east: number, north: number];

export type FieldMap = {
  /** Owner name field(s); first non-empty wins. */
  owner: string[];
  /** Second owner / care-of line. */
  owner2?: string[];
  /** Mailing address parts, joined with ", ". */
  mail?: string[];
  /** Site / situs address parts, joined with ", ". */
  site?: string[];
  acres?: string;
  /** Square-foot field to convert to acres when no acres field exists. */
  sqft?: string;
  parcelId?: string;
  county?: string;
  value?: string;
  legal?: string;
  /** Public-land specific */
  manager?: string;
  managerType?: string;
  access?: string;
  unitName?: string;
  designation?: string;
};

export type SourceKind = 'parcel' | 'public';

export type DataSource = {
  id: string;
  name: string;
  kind: SourceKind;
  /** Layer URL, ending in /FeatureServer/<n> or /MapServer/<n>. */
  url: string;
  /** Short coverage label, e.g. "NC" or "US". */
  coverage: string;
  bbox: Bbox;
  fields: FieldMap;
  /** Restrict outFields to keep downloads small. Defaults to every mapped field. */
  extraFields?: string[];
  attribution: string;
  /** Optional link template to the county/state record. {id} = parcel id. */
  recordUrl?: string;
  /**
   * 'query' (default) uses layer/query with f=geojson. 'identify' is for
   * MapServers that have query disabled but still answer identify requests.
   */
  protocol?: 'query' | 'identify';
  /** Geometry generalization in degrees (default ~0.5 m). */
  maxOffset?: number;
  /** How owner names are written when there's no comma. Default 'last-first' (SMITH JOHN). */
  ownerOrder?: 'last-first' | 'first-last';
  /** Public-land layers that are a single agency: fixed manager name / map color class / access code. */
  publicManager?: string;
  publicClass?: string;
  publicAccess?: string;
  /**
   * Attribute holding a link to the parcel's official online record (opened in the
   * browser). Used when the layer itself has no owner mailing address.
   */
  recordLinkField?: string;
  recordLinkLabel?: string;
  /** Shown in the sources list, e.g. data caveats. */
  note?: string;
  custom?: boolean;
};

export const BUILTIN_SOURCES: DataSource[] = [
  {
    id: 'padus',
    name: 'PAD-US Public Lands (USGS)',
    kind: 'public',
    url: 'https://services.arcgis.com/v01gqwM5QqNysAAi/arcgis/rest/services/Fee_Managers_PADUS/FeatureServer/0',
    coverage: 'US',
    bbox: [-180, 17, -64, 72],
    // Public-land units can be enormous (whole national forests); store them generalized to ~5 m.
    maxOffset: 0.00005,
    fields: {
      owner: ['Own_Name'],
      manager: 'Mang_Name',
      managerType: 'Mang_Type',
      access: 'Pub_Access',
      unitName: 'Unit_Nm',
      designation: 'Des_Tp',
      acres: 'GIS_Acres',
      county: 'State_Nm',
    },
    extraFields: ['Own_Type', 'Loc_Own', 'Loc_Mang', 'Loc_Nm', 'GAP_Sts', 'Date_Est', 'Comments'],
    attribution: 'U.S. Geological Survey, Protected Areas Database of the United States (PAD-US)',
  },
  {
    id: 'nc',
    name: 'North Carolina Statewide Parcels (NC OneMap)',
    kind: 'parcel',
    url: 'https://services.nconemap.gov/secure/rest/services/NC1Map_Parcels/FeatureServer/1',
    coverage: 'NC',
    bbox: [-84.33, 33.84, -75.46, 36.59],
    fields: {
      owner: ['ownname'],
      owner2: ['ownname2'],
      mail: ['mailadd', 'munit', 'mcity', 'mstate', 'mzip'],
      site: ['siteadd', 'scity'],
      acres: 'gisacres',
      parcelId: 'parno',
      county: 'cntyname',
      value: 'parval',
      legal: 'legdecfull',
    },
    extraFields: ['saledatetx', 'parusedesc', 'owntype', 'landval', 'improvval', 'structyear'],
    attribution: 'NC OneMap / NC Center for Geographic Information & Analysis',
  },
  {
    id: 'tx',
    name: 'Texas StratMap Land Parcels (TxGIO)',
    kind: 'parcel',
    url: 'https://feature.geographic.texas.gov/arcgis/rest/services/Parcels/stratmap_land_parcels_48_most_recent/MapServer/0',
    coverage: 'TX',
    bbox: [-106.65, 25.84, -93.51, 36.5],
    // TxGIO disables `query` on this service; identify returns the same records (field aliases are upper-case).
    protocol: 'identify',
    fields: {
      owner: ['OWNER_NAME'],
      owner2: ['NAME_CARE'],
      mail: ['MAIL_LINE1', 'MAIL_LINE2', 'MAIL_CITY', 'MAIL_STAT', 'MAIL_ZIP'],
      site: ['SITUS_ADDR'],
      acres: 'GIS_AREA',
      parcelId: 'PROP_ID',
      county: 'COUNTY',
      value: 'MKT_VALUE',
      legal: 'LEGAL_DESC',
    },
    extraFields: ['MAIL_ADDR', 'LEGAL_AREA', 'LAND_VALUE', 'IMP_VALUE', 'TAX_YEAR', 'STAT_LAND_USE'],
    attribution: 'Texas Geographic Information Office (TxGIO) StratMap',
  },
  {
    id: 'fl',
    name: 'Florida Statewide Cadastral (FL DOR)',
    kind: 'parcel',
    url: 'https://services9.arcgis.com/Gh9awoU677aKree0/arcgis/rest/services/Florida_Statewide_Cadastral/FeatureServer/0',
    coverage: 'FL',
    bbox: [-87.63, 24.4, -80.03, 31.0],
    fields: {
      owner: ['OWN_NAME'],
      mail: ['OWN_ADDR1', 'OWN_ADDR2', 'OWN_CITY', 'OWN_STATE', 'OWN_ZIPCD'],
      site: ['PHY_ADDR1', 'PHY_CITY'],
      sqft: 'LND_SQFOOT',
      parcelId: 'PARCEL_ID',
      county: 'CO_NO',
      value: 'JV',
      legal: 'S_LEGAL',
    },
    extraFields: ['DOR_UC', 'SALE_PRC1', 'SALE_YR1', 'ACT_YR_BLT', 'TWN', 'RNG', 'SEC'],
    attribution: 'Florida Department of Revenue',
  },
  {
    id: 'ar',
    name: 'Arkansas Parcel Polygons (Arkansas GIS Office)',
    kind: 'parcel',
    url: 'https://gis.arkansas.gov/arcgis/rest/services/FEATURESERVICES/Planning_Cadastre/FeatureServer/6',
    coverage: 'AR',
    bbox: [-94.62, 33.0, -89.64, 36.5],
    fields: {
      owner: ['ownername'],
      site: ['adrlabel', 'adrcity', 'adrzip5'],
      parcelId: 'parcelid',
      county: 'county',
      value: 'totalvalue',
      legal: 'parcellgl',
    },
    extraFields: ['section', 'township', 'range', 'parceltype', 'camadate'],
    attribution: 'Arkansas GIS Office',
  },
  {
    id: 'nj',
    name: 'New Jersey MOD-IV Parcels (NJOGIS)',
    note: 'NJ redacts owner names under Daniel\'s Law; boundaries, owner mailing street and values are included.',
    kind: 'parcel',
    url: 'https://maps.nj.gov/arcgis/rest/services/Framework/Cadastral/MapServer/0',
    coverage: 'NJ',
    bbox: [-75.56, 38.93, -73.89, 41.36],
    fields: {
      owner: ['OWNER_NAME'],
      mail: ['ST_ADDRESS', 'CITY_STATE', 'ZIP_CODE'],
      site: ['PROP_LOC', 'MUN_NAME'],
      acres: 'CALC_ACRE',
      parcelId: 'PAMS_PIN',
      county: 'COUNTY',
      value: 'NET_VALUE',
    },
    extraFields: ['PROP_CLASS', 'LAND_DESC', 'DEED_DATE', 'SALE_PRICE'],
    attribution: 'NJ Office of GIS / NJ Division of Taxation MOD-IV',
  },
  {
    id: 'wi',
    name: 'Wisconsin Statewide Parcels (WI DOA)',
    kind: 'parcel',
    url: 'https://services3.arcgis.com/n6uYoouQZW75n5WI/arcgis/rest/services/Wisconsin_Statewide_Parcels_DB/FeatureServer/0',
    coverage: 'WI',
    ownerOrder: 'first-last',
    bbox: [-92.89, 42.49, -86.25, 47.31],
    fields: {
      owner: ['OWNERNME1'],
      owner2: ['OWNERNME2'],
      mail: ['PSTLADRESS'],
      site: ['SITEADRESS', 'PLACENAME'],
      acres: 'GISACRES',
      parcelId: 'PARCELID',
      county: 'CONAME',
      value: 'ESTFMKVALUE',
    },
    extraFields: ['DEEDACRES', 'PROPCLASS', 'MFLVALUE', 'TAXROLLYEAR'],
    attribution: 'Wisconsin Department of Administration, Statewide Parcel Map Initiative',
  },
  {
    id: 'mt',
    name: 'Montana Cadastral Parcels (MT State Library)',
    kind: 'parcel',
    url: 'https://services.arcgis.com/qnjIrwR8z5Izc0ij/arcgis/rest/services/Montana_Cadastral_Framework/FeatureServer/1',
    coverage: 'MT',
    bbox: [-116.05, 44.36, -104.04, 49.0],
    fields: {
      owner: ['OwnerName'],
      mail: ['OwnerAddress1', 'OwnerAddress2', 'OwnerAddress3', 'OwnerCity', 'OwnerState', 'OwnerZipCode'],
      site: ['AddressLine1', 'AddressLine2', 'CityStateZip'],
      acres: 'GISAcres',
      parcelId: 'PARCELID',
      county: 'CountyName',
      value: 'TotalValue',
      legal: 'LegalDescriptionShort',
    },
    extraFields: ['Township', 'Range', 'Section', 'PropType', 'GrazingAcres', 'ForestAcres', 'TotalAcres'],
    attribution: 'Montana State Library, Montana Cadastral Framework',
  },
  {
    id: 'vt',
    name: 'Vermont Standardized Parcels (VCGI)',
    kind: 'parcel',
    url: 'https://services1.arcgis.com/BkFxaEFNwHqX3tAw/arcgis/rest/services/FS_VCGI_OPENDATA_Cadastral_VTPARCELS_poly_standardized_parcels_SP_v1/FeatureServer/0',
    coverage: 'VT',
    bbox: [-73.44, 42.73, -71.46, 45.02],
    fields: {
      owner: ['OWNER1'],
      owner2: ['OWNER2'],
      mail: ['ADDRGL1', 'ADDRGL2', 'CITYGL', 'STGL', 'ZIPGL'],
      site: ['E911ADDR', 'TNAME'],
      acres: 'ACRESGL',
      parcelId: 'SPAN',
      county: 'TNAME',
      value: 'REAL_FLV',
      legal: 'DESCPROP',
    },
    extraFields: ['CAT', 'LOCAPROP'],
    attribution: 'Vermont Center for Geographic Information (VCGI)',
  },
  {
    id: 'wv',
    name: 'West Virginia Statewide Parcels (WV GIS Technical Center)',
    kind: 'parcel',
    url: 'https://services.wvgis.wvu.edu/arcgis/rest/services/Planning_Cadastre/WV_Parcels/MapServer/0',
    coverage: 'WV',
    bbox: [-82.64, 37.2, -77.72, 40.64],
    fields: {
      owner: ['FullOwnerName', 'OWNER1'],
      owner2: ['OWNER2'],
      // already a full "street, city, ST zip" line
      mail: ['FullOwnerAddress'],
      site: ['FullPhysicalAddress'],
      acres: 'CALC_ACRE',
      parcelId: 'GISPID',
      legal: 'FullLegalDescription',
    },
    extraFields: ['CountyID', 'Dist', 'Label'],
    attribution: 'West Virginia GIS Technical Center / WV State Tax Department',
  },
  {
    id: 'ms',
    name: 'Mississippi Statewide Parcels (county assessors, compiled for MDEQ)',
    kind: 'parcel',
    url: 'https://gis.waggonereng.com/server/rest/services/Hosted/Mississippi_Parcels_Staewide/FeatureServer/3',
    coverage: 'MS',
    bbox: [-91.66, 30.17, -88.1, 35.0],
    fields: {
      owner: ['ownname'],
      mail: ['mailadd1', 'mcity1', 'mstate1', 'mzip1'],
      site: ['siteadd', 'scity'],
      acres: 'gisacres',
      parcelId: 'parno',
      county: 'cntyname',
      value: 'totval',
      legal: 'legldesc',
    },
    extraFields: ['taxacres', 'taxyear', 'deeddate', 'section', 'twsp', 'range'],
    note: 'Official statewide compilation of county tax-assessor data (2022), hosted by the state’s contractor Waggoner Engineering rather than a .gov server — may be dated in fast-changing areas.',
    attribution: 'Mississippi county tax assessors via MDEQ statewide parcel compilation (hosted by Waggoner Engineering)',
  },
  {
    id: 'co',
    name: 'Colorado Public Parcels (Colorado OIT / county assessors)',
    kind: 'parcel',
    url: 'https://gis.colorado.gov/public/rest/services/Address_and_Parcel/Colorado_Public_Parcels/FeatureServer/0',
    coverage: 'CO',
    bbox: [-109.06, 36.99, -102.04, 41.0],
    fields: {
      owner: ['owner'],
      owner2: ['owner2'],
      mail: ['ownerAdd', 'ownAddCty', 'ownAddStt', 'ownAddZip'],
      site: ['situsAdd', 'sitAddCty'],
      acres: 'landAcres',
      parcelId: 'parcel_id',
      county: 'countyName',
      value: 'apprValTot',
      legal: 'legalDesc',
    },
    extraFields: ['URL', 'landUseDsc', 'saleDate', 'salePrice'],
    recordLinkField: 'URL',
    recordLinkLabel: 'County assessor record',
    note: 'Composite of counties that share data with the state; a few counties do not participate.',
    attribution: 'Colorado Governor’s Office of Information Technology; Colorado county assessors',
  },
  {
    id: 'ct',
    name: 'Connecticut CAMA and Parcels (CT OPM)',
    kind: 'parcel',
    url: 'https://services3.arcgis.com/3FL1kr7L4LvwA2Kb/arcgis/rest/services/Connecticut_CAMA_and_Parcel_Layer/FeatureServer/0',
    coverage: 'CT',
    bbox: [-73.73, 40.98, -71.79, 42.05],
    fields: {
      owner: ['Owner'],
      owner2: ['Co_Owner'],
      mail: ['Mailing_Address', 'Mailing_City', 'Mailing_State', 'Mailing_Zip'],
      site: ['Location', 'Property_City'],
      acres: 'Land_Acres',
      parcelId: 'Parcel_ID',
      county: 'Town_Name',
      value: 'Assessed_Total',
    },
    extraFields: ['State_Use_Description', 'Sale_Date', 'Sale_Price'],
    attribution: 'Connecticut Office of Policy and Management',
  },
  {
    id: 'ma',
    name: 'MassGIS Level 3 Parcels (Massachusetts)',
    kind: 'parcel',
    url: 'https://arcgisserver.digital.mass.gov/arcgisserver/rest/services/AGOL/L3Parcels_feature_service/FeatureServer/0',
    coverage: 'MA',
    bbox: [-73.51, 41.24, -69.93, 42.89],
    fields: {
      owner: ['OWNER1'],
      owner2: ['OWN_CO'],
      mail: ['OWN_ADDR', 'OWN_CITY', 'OWN_STATE', 'OWN_ZIP'],
      site: ['SITE_ADDR', 'CITY'],
      parcelId: 'MAP_PAR_ID',
      county: 'CITY',
      value: 'TOTAL_VAL',
    },
    extraFields: ['USE_DESC', 'LS_DATE', 'LS_PRICE', 'FY'],
    attribution: 'MassGIS (Bureau of Geographic Information), Commonwealth of Massachusetts',
  },
  {
    id: 'tn',
    name: 'Tennessee Property Boundaries (TN Comptroller / OIR)',
    kind: 'parcel',
    url: 'https://services1.arcgis.com/YuVBSS7Y1of2Qud1/arcgis/rest/services/Tennessee_Property_Boundaries_Public_Use/FeatureServer/0',
    coverage: 'TN',
    bbox: [-90.31, 34.98, -81.65, 36.68],
    fields: {
      owner: ['OWNER'],
      owner2: ['OWNER2'],
      site: ['ADDRESS'],
      acres: 'DEEDAC',
      parcelId: 'PARCELID',
      county: 'COUNTY_NAME',
    },
    extraFields: ['GISLINK', 'LINK_TPAD', 'SUBDIV', 'LOT', 'PARCEL_TYPE'],
    // The statewide layer has no mailing address; each parcel's TPAD assessment record shows it.
    recordLinkField: 'LINK_TPAD',
    recordLinkLabel: 'State tax record (TPAD)',
    note: '86 of 95 counties (Davidson, Shelby, Knox, Hamilton and a few others publish separately — add them as county sources). Owner mailing address is on each parcel’s state TPAD record (one tap from the parcel).',
    attribution: 'Tennessee Comptroller of the Treasury, Office of Local Government; TN Office of Information Resources',
  },
  {
    id: 'twra',
    name: 'TWRA Wildlife Management Areas (Tennessee)',
    kind: 'public',
    url: 'https://services3.arcgis.com/PWXNAH2YKmZY7lBq/arcgis/rest/services/TWRA_Lands_FieldMap_Nov26_updated/FeatureServer/0',
    coverage: 'TN',
    bbox: [-90.31, 34.98, -81.65, 36.68],
    fields: {
      owner: [],
      unitName: 'NAME',
      designation: 'CATEGORY',
      acres: 'ACRES_CALC',
    },
    extraFields: ['NAME2'],
    publicManager: 'Tennessee Wildlife Resources Agency',
    publicClass: 'state',
    note: 'Owned and managed hunting lands. Seasons, permits and quota hunts vary by WMA — check TWRA regulations.',
    attribution: 'Tennessee Wildlife Resources Agency',
  },
];

/** All attribute fields to request from a source. */
export function outFieldsFor(src: DataSource): string[] {
  const f = src.fields;
  const names = new Set<string>();
  const add = (v?: string | string[]) => {
    if (!v) return;
    (Array.isArray(v) ? v : [v]).forEach((n) => n && names.add(n));
  };
  add(f.owner);
  add(f.owner2);
  add(f.mail);
  add(f.site);
  add(f.acres);
  add(f.sqft);
  add(f.parcelId);
  add(f.county);
  add(f.value);
  add(f.legal);
  add(f.manager);
  add(f.managerType);
  add(f.access);
  add(f.unitName);
  add(f.designation);
  add(src.extraFields);
  return [...names];
}

export function bboxIntersects(a: Bbox, b: Bbox): boolean {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

/**
 * Guess a field map from an arbitrary ArcGIS layer's field list. Used when a
 * user adds a custom county/state parcel layer.
 */
export function guessFieldMap(fieldNames: string[]): FieldMap {
  const lower = fieldNames.map((n) => n.toLowerCase());
  const find = (...patterns: RegExp[]) => {
    for (const p of patterns) {
      const i = lower.findIndex((n) => p.test(n));
      if (i >= 0) return fieldNames[i];
    }
    return undefined;
  };
  const findAll = (...patterns: RegExp[]) =>
    fieldNames.filter((_, i) => patterns.some((p) => p.test(lower[i])));

  const owner = find(/^own(er)?_?n(a)?me?1?$/, /^owner1?$/, /owner.*name/, /^own.*nm/, /^name1?$/);
  const owner2 = find(/^own(er)?_?n(a)?me?2$/, /^owner2$/, /care/);
  // includes NC-style m-prefixed parts (mailadd, munit, mcity, mstate, mzip)
  const mail = findAll(/^mail/, /^m_?(add|addr|address|unit|city|st|stat|state|zip|zip5|zipcode)$/, /^own(er)?_?(addr|add|street|city|state|st|zip)/, /pstladr/);
  const site = findAll(/^situs/, /^site_?add/, /^prop_?(add|loc)/, /^phy_?addr/, /^siteadr/);
  return {
    owner: owner ? [owner] : [],
    owner2: owner2 ? [owner2] : undefined,
    mail: mail.length ? mail : undefined,
    site: site.length ? site.slice(0, 3) : undefined,
    acres: find(/gis_?acres?/, /^acres?$/, /calc_?acre/, /deed_?acres?/, /acre/),
    parcelId: find(/^parcel_?id$/, /^pin$/, /^parno$/, /^apn$/, /parcel/, /^prop_?id/),
    county: find(/^county(_?name)?$/, /^cnty_?name/, /^coname/),
    value: find(/^(tot(al)?|mkt|market|just|appr)_?val/, /^parval/, /value/),
    legal: find(/^legal/, /legdesc/, /^legdecfull$/),
  };
}

/** Convert an ArcGIS layer extent to WGS84 (handles 4326 and Web Mercator). */
export function extentToBbox(ext: any): Bbox | null {
  if (!ext) return null;
  const wkid = ext.spatialReference?.latestWkid ?? ext.spatialReference?.wkid;
  if (wkid === 4326 || wkid === 4269) return [ext.xmin, ext.ymin, ext.xmax, ext.ymax];
  if (wkid === 3857 || wkid === 102100) {
    const lon = (x: number) => (x / 6378137) * (180 / Math.PI);
    const lat = (y: number) => (Math.atan(Math.exp(y / 6378137)) * 2 - Math.PI / 2) * (180 / Math.PI);
    return [lon(ext.xmin), lat(ext.ymin), lon(ext.xmax), lat(ext.ymax)];
  }
  return null;
}
