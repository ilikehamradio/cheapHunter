/**
 * Registry of public government GIS layers Cheap Hunter can pull from.
 *
 * Every entry is an ArcGIS REST layer (FeatureServer/MapServer) that supports
 * `query` with `f=geojson` and pagination. The field map normalizes each
 * state's schema into the common shape used by the app.
 *
 * Private parcels are property lines only: the app requests and keeps the parcel ID, county,
 * acres and a link to the official record, never who owns the land (see normalize in landData).
 *
 * Users can add their own county/state layer from the Data Sources screen;
 * those are stored in the `custom_sources` table and merged in at runtime.
 */

/** Identifying User-Agent sent to every data, weather and place-search service (their usage policies ask for one). */
export const USER_AGENT = 'CheapHunter/1.2 (offline hunting map; https://github.com/ilikehamradio/cheapHunter)';

export type Bbox = [west: number, south: number, east: number, north: number];

export type FieldMap = {
  /** Public land only: owning agency field(s); first non-empty wins. */
  owner?: string[];
  acres?: string;
  /** Square-foot field to convert to acres when no acres field exists. */
  sqft?: string;
  parcelId?: string;
  county?: string;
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
  /** Public land only: more fields to request and keep. */
  extraFields?: string[];
  /** The layer's object-id field (default OBJECTID). */
  idField?: string;
  attribution: string;
  /**
   * 'query' (default) uses layer/query with f=geojson. 'identify' is for
   * MapServers that have query disabled but still answer identify requests.
   */
  protocol?: 'query' | 'identify';
  /** Geometry generalization in degrees (default ~0.5 m). */
  maxOffset?: number;
  /** Public-land layers that are a single agency: fixed manager name / map color class / access code. */
  publicManager?: string;
  publicClass?: string;
  publicAccess?: string;
  /** Attribute holding a link to the parcel's official online record (opened in the browser). */
  recordLinkField?: string;
  recordLinkLabel?: string;
  /** Shown in the sources list, e.g. data caveats. */
  note?: string;
  /** Why this source is shown as property lines only with no parcel IDs (a privacy law). */
  withheld?: string;
  custom?: boolean;
};

/** Why New Jersey parcels have no parcel IDs or other details. */
export const NJ_WITHHELD =
  'Cheap Hunter never stores or shows who owns private land, in any state. In New Jersey it also leaves out parcel IDs and every other ' +
  'detail of the record, because Daniel’s Law (P.L.2020, c.125) protects the home addresses of judges, prosecutors, law enforcement ' +
  'officers and their families, and a parcel record can point to a protected person’s home. To find out who owns a tract, ask the ' +
  'municipal tax assessor or the county tax board.';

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
    // only what the app shows (Loc_Mang on the land card); nothing else is requested or kept
    extraFields: ['Loc_Mang'],
    attribution:
      'U.S. Geological Survey (USGS) Gap Analysis Project (GAP), 2025, Protected Areas Database of the United States (PAD-US) 4.1 (2025): U.S. Geological Survey data release, doi:10.5066/P96WBCHS',
  },
  {
    id: 'nc',
    name: 'North Carolina Statewide Parcels (NC OneMap)',
    kind: 'parcel',
    url: 'https://services.nconemap.gov/secure/rest/services/NC1Map_Parcels/FeatureServer/1',
    coverage: 'NC',
    idField: 'objectid',
    bbox: [-84.33, 33.84, -75.46, 36.59],
    fields: { acres: 'gisacres', parcelId: 'parno', county: 'cntyname' },
    attribution: 'NC OneMap / NC Center for Geographic Information & Analysis; North Carolina counties',
  },
  {
    id: 'tx',
    name: 'Texas StratMap Land Parcels (TxGIO)',
    kind: 'parcel',
    url: 'https://feature.geographic.texas.gov/arcgis/rest/services/Parcels/stratmap_land_parcels_48_most_recent/MapServer/0',
    coverage: 'TX',
    idField: 'objectid',
    bbox: [-106.65, 25.84, -93.51, 36.5],
    // TxGIO disables `query` on this service; identify returns the same records (field aliases are upper-case).
    protocol: 'identify',
    fields: { acres: 'GIS_AREA', parcelId: 'PROP_ID', county: 'COUNTY' },
    attribution: 'Texas Geographic Information Office (TxGIO) StratMap; Texas appraisal districts',
  },
  {
    id: 'fl',
    name: 'Florida Statewide Cadastral (FL DOR)',
    kind: 'parcel',
    url: 'https://services9.arcgis.com/Gh9awoU677aKree0/arcgis/rest/services/Florida_Statewide_Cadastral/FeatureServer/0',
    coverage: 'FL',
    bbox: [-87.63, 24.4, -80.03, 31.0],
    fields: { sqft: 'LND_SQFOOT', parcelId: 'PARCEL_ID', county: 'CO_NO' },
    attribution: 'Florida’s county property appraisers; Florida Department of Revenue, Property Tax Oversight',
  },
  {
    id: 'ar',
    name: 'Arkansas Parcel Polygons (Arkansas GIS Office)',
    kind: 'parcel',
    url: 'https://gis.arkansas.gov/arcgis/rest/services/FEATURESERVICES/Planning_Cadastre/FeatureServer/6',
    coverage: 'AR',
    idField: 'objectid',
    bbox: [-94.62, 33.0, -89.64, 36.5],
    fields: { parcelId: 'parcelid', county: 'county' },
    attribution: 'Arkansas GIS Office; Arkansas county assessors',
  },
  {
    id: 'nj',
    name: 'New Jersey Parcel Boundaries (NJOGIS)',
    kind: 'parcel',
    url: 'https://maps.nj.gov/arcgis/rest/services/Framework/Cadastral/MapServer/0',
    coverage: 'NJ',
    bbox: [-75.56, 38.93, -73.89, 41.36],
    fields: {},
    withheld: NJ_WITHHELD,
    note: 'Property lines only, with no parcel IDs, because of Daniel’s Law.',
    attribution: 'NJ Office of Information Technology, Office of GIS (NJOGIS)',
  },
  {
    id: 'wi',
    name: 'Wisconsin Statewide Parcels (WI DOA)',
    kind: 'parcel',
    url: 'https://services3.arcgis.com/n6uYoouQZW75n5WI/arcgis/rest/services/Wisconsin_Statewide_Parcels_DB/FeatureServer/0',
    coverage: 'WI',
    bbox: [-92.89, 42.49, -86.25, 47.31],
    fields: { acres: 'GISACRES', parcelId: 'PARCELID', county: 'CONAME' },
    attribution: 'Wisconsin State Cartographer’s Office; Wisconsin Land Information Program (Department of Administration)',
  },
  {
    id: 'mt',
    name: 'Montana Cadastral Parcels (MT State Library)',
    kind: 'parcel',
    url: 'https://services.arcgis.com/qnjIrwR8z5Izc0ij/arcgis/rest/services/Montana_Cadastral_Framework/FeatureServer/1',
    coverage: 'MT',
    bbox: [-116.05, 44.36, -104.04, 49.0],
    fields: { acres: 'GISAcres', parcelId: 'PARCELID', county: 'CountyName' },
    attribution: 'Montana State Library, Montana Cadastral Framework; Montana Department of Revenue and counties',
  },
  {
    id: 'vt',
    name: 'Vermont Standardized Parcels (VCGI)',
    kind: 'parcel',
    url: 'https://services1.arcgis.com/BkFxaEFNwHqX3tAw/arcgis/rest/services/FS_VCGI_OPENDATA_Cadastral_VTPARCELS_poly_standardized_parcels_SP_v1/FeatureServer/0',
    coverage: 'VT',
    bbox: [-73.44, 42.73, -71.46, 45.02],
    fields: { acres: 'ACRESGL', parcelId: 'SPAN', county: 'TNAME' },
    attribution: 'Vermont Center for Geographic Information (VCGI); Vermont municipalities',
  },
  {
    id: 'wv',
    name: 'West Virginia Statewide Parcels (WV GIS Technical Center)',
    kind: 'parcel',
    url: 'https://services.wvgis.wvu.edu/arcgis/rest/services/Planning_Cadastre/WV_Parcels/MapServer/0',
    coverage: 'WV',
    bbox: [-82.64, 37.2, -77.72, 40.64],
    fields: { acres: 'CALC_ACRE', parcelId: 'GISPID' },
    attribution: 'West Virginia GIS Technical Center / WV State Tax Department; West Virginia county assessors',
  },
  {
    id: 'ms',
    name: 'Mississippi Statewide Parcels (county assessors, compiled for MDEQ)',
    kind: 'parcel',
    url: 'https://gis.waggonereng.com/server/rest/services/Hosted/Mississippi_Parcels_Staewide/FeatureServer/3',
    coverage: 'MS',
    idField: 'objectid',
    bbox: [-91.66, 30.17, -88.1, 35.0],
    fields: { acres: 'gisacres', parcelId: 'parno', county: 'cntyname' },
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
    fields: { acres: 'landAcres', parcelId: 'parcel_id', county: 'countyName' },
    recordLinkField: 'URL',
    recordLinkLabel: 'County assessor record',
    note: 'Composite of counties that share data with the state; a few counties do not participate.',
    attribution: 'State of Colorado Public parcels, accessed on the date each area was downloaded from https://gis.colorado.gov/public/rest/services/Address_and_Parcel (Colorado Governor’s Office of Information Technology); Colorado county assessors',
  },
  {
    id: 'ct',
    name: 'Connecticut CAMA and Parcels (CT OPM)',
    kind: 'parcel',
    url: 'https://services3.arcgis.com/3FL1kr7L4LvwA2Kb/arcgis/rest/services/Connecticut_CAMA_and_Parcel_Layer/FeatureServer/0',
    coverage: 'CT',
    bbox: [-73.73, 40.98, -71.79, 42.05],
    fields: { acres: 'Land_Acres', parcelId: 'Parcel_ID', county: 'Town_Name' },
    attribution: 'Connecticut Office of Policy and Management',
  },
  {
    id: 'ma',
    name: 'MassGIS Level 3 Parcels (Massachusetts)',
    kind: 'parcel',
    url: 'https://arcgisserver.digital.mass.gov/arcgisserver/rest/services/AGOL/L3Parcels_feature_service/FeatureServer/0',
    coverage: 'MA',
    bbox: [-73.51, 41.24, -69.93, 42.89],
    fields: { parcelId: 'MAP_PAR_ID', county: 'CITY' },
    attribution: 'Bureau of Geographic Information (MassGIS), Commonwealth of Massachusetts, Executive Office of Technology Services and Security',
  },
  {
    id: 'tn',
    name: 'Tennessee Property Boundaries (TN Comptroller / OIR)',
    kind: 'parcel',
    url: 'https://services1.arcgis.com/YuVBSS7Y1of2Qud1/arcgis/rest/services/Tennessee_Property_Boundaries_Public_Use/FeatureServer/0',
    coverage: 'TN',
    bbox: [-90.31, 34.98, -81.65, 36.68],
    fields: { acres: 'DEEDAC', parcelId: 'PARCELID', county: 'COUNTY_NAME' },
    recordLinkField: 'LINK_TPAD',
    recordLinkLabel: 'State tax record (TPAD)',
    note: '86 of 95 counties (Davidson, Shelby, Knox, Hamilton and a few others publish separately — add them as county sources). Each parcel links to its state TPAD record.',
    attribution: 'Tennessee Comptroller of the Treasury, Division of Property Assessments',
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
  {
    id: 'ny',
    name: 'New York Tax Parcels (NYS ITS / Office of Real Property Tax Services)',
    kind: 'parcel',
    url: 'https://services6.arcgis.com/EbVsqZ18sv1kVJ3k/arcgis/rest/services/NYS_Tax_Parcels_Public/FeatureServer/1',
    coverage: 'NY',
    bbox: [-79.76, 40.5, -71.86, 45.02],
    fields: { acres: 'ACRES', parcelId: 'PRINT_KEY', county: 'COUNTY_NAME' },
    note: 'Counties that share their data with the state (most of upstate). Others, such as Greene and Westchester, are published separately — add them as county sources.',
    attribution: 'NYS Office of Information Technology Services; NYS Department of Taxation and Finance, Office of Real Property Tax Services; contributing counties',
  },
  {
    id: 'oh',
    name: 'Ohio Statewide Parcels (ODNR / county auditors)',
    kind: 'parcel',
    url: 'https://utility.arcgis.com/usrsvcs/servers/213022e8a0644d62a1f03031202039ff/rest/services/Hosted/Statewide_Parcels_ODNR_WebMerc/FeatureServer/10',
    coverage: 'OH',
    idField: 'objectid',
    bbox: [-84.82, 38.4, -80.52, 41.98],
    fields: { acres: 'assr_acres', parcelId: 'pin', county: 'county' },
    recordLinkField: 'aud_link',
    recordLinkLabel: 'County auditor record',
    note: 'All 88 counties, compiled by ODNR in 2023. Each parcel links to its county auditor record.',
    attribution: 'Ohio Geographically Referenced Information Program (OGRIP); Ohio county auditors (hosted by the Ohio Department of Natural Resources)',
  },
  {
    id: 'mn',
    name: 'Minnesota Open Parcels (MnGeo)',
    kind: 'parcel',
    url: 'https://enterprise.gisdata.mn.gov/aghost/rest/services/us_mn_state_mngeo/plan_parcels_open/FeatureServer/0',
    coverage: 'MN',
    idField: 'objectid',
    bbox: [-97.24, 43.5, -89.49, 49.38],
    fields: { acres: 'acres_poly', parcelId: 'county_pin', county: 'co_name' },
    note: '60 of 87 counties have opened their data to the state. The rest (Beltrami, Kandiyohi, Pine, Todd and others) publish on their own — add them as county sources.',
    attribution: 'Minnesota Geospatial Information Office (MnGeo); Minnesota counties',
  },
  {
    id: 'id',
    name: 'Idaho Public Parcels (Idaho ITS)',
    kind: 'parcel',
    url: 'https://services1.arcgis.com/CNPdEkvnGl65jCX8/arcgis/rest/services/Public_Idaho_Parcels_/FeatureServer/7',
    coverage: 'ID',
    bbox: [-117.24, 41.99, -111.04, 49.0],
    fields: { acres: 'ASR_ACRES', parcelId: 'PARCEL_ID', county: 'County' },
    note: '13 of 44 counties (Ada, Bear Lake, Boise, Camas, Gooding, Jerome, Lincoln, Minidoka, Nez Perce, Oneida, Teton, Valley, Washington).',
    attribution: 'State of Idaho Office of Information Technology Services; Idaho county assessors',
  },
  {
    id: 'md',
    name: 'Maryland Parcel Boundaries (MD Dept. of Planning / SDAT)',
    kind: 'parcel',
    url: 'https://mdgeodata.md.gov/imap/rest/services/PlanningCadastre/MD_ParcelBoundaries/MapServer/0',
    coverage: 'MD',
    bbox: [-79.49, 37.91, -75.05, 39.72],
    fields: { acres: 'ACRES', parcelId: 'ACCTID', county: 'JURSCODE' },
    recordLinkField: 'SDATWEBADR',
    recordLinkLabel: 'State property record (SDAT)',
    note: 'Each parcel links to its state SDAT record.',
    attribution: 'State of Maryland, Maryland Department of Planning; Maryland State Department of Assessments and Taxation',
  },
  {
    id: 'va',
    name: 'Virginia Parcels (VGIN)',
    kind: 'parcel',
    url: 'https://vginmaps.vdem.virginia.gov/arcgis/rest/services/VA_Base_Layers/VA_Parcels/FeatureServer/0',
    coverage: 'VA',
    bbox: [-83.68, 36.54, -75.24, 39.47],
    fields: { parcelId: 'PARCELID', county: 'LOCALITY' },
    attribution: 'Virginia Geographic Information Network (VGIN), Virginia Department of Emergency Management',
  },
  {
    id: 'de',
    name: 'Delaware State Parcels (FirstMap)',
    kind: 'parcel',
    url: 'https://enterprise.firstmap.delaware.gov/arcgis/rest/services/PlanningCadastre/DE_StateParcels/FeatureServer/0',
    coverage: 'DE',
    bbox: [-75.79, 38.45, -75.05, 39.84],
    fields: { acres: 'ACRES', parcelId: 'PIN', county: 'COUNTY' },
    attribution: 'Delaware FirstMap, Delaware Department of Technology and Information; New Castle, Kent and Sussex counties',
  },
  {
    id: 'in',
    name: 'Indiana Parcel Boundaries (IndianaMap)',
    kind: 'parcel',
    url: 'https://gisdata.in.gov/server/rest/services/Hosted/Parcel_Boundaries_of_Indiana_Current/FeatureServer/0',
    coverage: 'IN',
    idField: 'objectid',
    bbox: [-88.1, 37.77, -84.78, 41.76],
    fields: { parcelId: 'parcel_id', county: 'source_originator' },
    attribution: 'Indiana Geographic Information Office (IndianaMap); Indiana counties',
  },
  {
    id: 'nd',
    name: 'North Dakota Parcels (NDGIS Hub)',
    kind: 'parcel',
    url: 'https://services1.arcgis.com/GOcSXpzwBHyk2nog/arcgis/rest/services/NDGISHUB_Parcels/FeatureServer/0',
    coverage: 'ND',
    bbox: [-104.05, 45.94, -96.55, 49.0],
    fields: { acres: 'CalculatedAcres', parcelId: 'GISID', county: 'CountyName' },
    attribution: 'North Dakota GIS Hub; North Dakota counties',
  },
  {
    id: 'nh',
    name: 'New Hampshire Parcel Mosaic (NH GRANIT)',
    kind: 'parcel',
    url: 'https://nhgeodata.unh.edu/hosting/rest/services/Hosted/CAD_ParcelMosaic/FeatureServer/1',
    coverage: 'NH',
    idField: 'objectid',
    bbox: [-72.56, 42.7, -70.7, 45.31],
    fields: { parcelId: 'displayid', county: 'town' },
    attribution: 'NH GRANIT, University of New Hampshire; NH Department of Revenue Administration',
  },
  {
    id: 'wa',
    name: 'Washington Statewide Parcels (WA OFM)',
    kind: 'parcel',
    url: 'https://services.arcgis.com/jsIt88o09Q0r1j8h/arcgis/rest/services/Current_Parcels/FeatureServer/0',
    coverage: 'WA',
    bbox: [-124.73, 45.54, -116.92, 49.0],
    fields: { parcelId: 'ORIG_PARCEL_ID' },
    recordLinkField: 'DATA_LINK',
    recordLinkLabel: 'County assessor record',
    note: 'Parcels link to the county assessor record where the county provides one.',
    attribution: 'Washington Technology Solutions (WaTech); Washington State counties',
  },
  {
    id: 'hi',
    name: 'Hawaii Statewide TMK Parcels (Hawaii Statewide GIS Program)',
    kind: 'parcel',
    url: 'https://geodata.hawaii.gov/arcgis/rest/services/ParcelsZoning/MapServer/25',
    coverage: 'HI',
    idField: 'objectid',
    bbox: [-160.25, 18.91, -154.81, 22.24],
    fields: { acres: 'gisacres', parcelId: 'tmk_txt', county: 'county' },
    recordLinkField: 'qpub_link',
    recordLinkLabel: 'County property record (qPublic)',
    attribution: 'Hawaii Statewide GIS Program, Office of Planning and Sustainable Development; Hawaii counties',
  },
  {
    id: 'me',
    name: 'Maine Parcels, Organized Towns (Maine GeoLibrary)',
    kind: 'parcel',
    url: 'https://services1.arcgis.com/RbMX0mRVOFNTdLzd/arcgis/rest/services/Maine_Parcels_Organized_Towns/FeatureServer/10',
    coverage: 'ME',
    bbox: [-71.08, 43.06, -66.95, 47.46],
    fields: { parcelId: 'MAP_BK_LOT', county: 'TOWN' },
    note: 'Organized towns only (not the unorganized territory of the north woods).',
    attribution: 'Maine GeoLibrary / Maine Office of GIS; Maine municipalities',
  },
];

/** One-line description of what a source provides, for the sources list. */
export function sourceSummary(src: DataSource): string {
  if (src.kind === 'public') return src.coverage === 'US' ? 'Public land nationwide' : 'Public hunting land';
  if (src.withheld) return 'Property lines only (state privacy law)';
  return src.recordLinkField ? `Property lines · links to ${src.recordLinkLabel ?? 'the official record'}` : 'Property lines and parcel IDs';
}

/**
 * The attribute fields to request from a source. For private parcels that is only the object id,
 * parcel ID, county, acres and record link (New Jersey: the object id alone).
 */
export function outFieldsFor(src: DataSource): string[] {
  const f = src.fields ?? {};
  const names = new Set<string>();
  // plain field names only: never '*' (every attribute) or anything else a crafted source might hold
  const add = (v?: string | string[]) => {
    if (!v) return;
    (Array.isArray(v) ? v : [v]).forEach((n) => typeof n === 'string' && FIELD_NAME.test(n) && names.add(n));
  };
  if (src.kind === 'parcel') {
    add(src.idField ?? 'OBJECTID');
    if (src.withheld) return [...names];
    add(f.parcelId);
    add(f.county);
    add(f.acres);
    add(f.sqft);
    add(src.recordLinkField);
    return [...names];
  }
  add(f.owner);
  add(f.acres);
  add(f.sqft);
  add(f.county);
  add(f.manager);
  add(f.managerType);
  add(f.access);
  add(f.unitName);
  add(f.designation);
  add(src.extraFields);
  return [...names];
}

const FIELD_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** The only attributes kept with a private parcel: its record link, when it's a web address. */
export function recordLinkAttrs(src: DataSource | null | undefined, props: Record<string, unknown> | null | undefined): Record<string, string> {
  const k = src?.recordLinkField;
  if (!k || !props) return {};
  // identify services may return field names in another case
  const hit = Object.keys(props).find((n) => n === k) ?? Object.keys(props).find((n) => n.toUpperCase() === k.toUpperCase());
  const v = hit ? String(props[hit] ?? '').trim() : '';
  return /^https?:\/\/\S+$/i.test(v) ? { [k]: v } : {};
}

export function bboxIntersects(a: Bbox, b: Bbox): boolean {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

/**
 * Field names that may hold an owner, address, value, legal description or sale record. A custom
 * source never maps one of these to the parcel ID, acres or county (which are requested and stored).
 */
const PRIVATE_FIELD = /own|name|addr|mail|site|situs|val|legal|desc|sale|deed|phone|tax/i;
/** Plain county-name fields, allowed for the county despite containing "name". */
const COUNTY_NAME_FIELD = /^(county|cnty|co)_?(name|nm)?$/i;

/** Whether a custom source may request this field for the given role. */
export function safeCustomField(role: 'parcelId' | 'acres' | 'county', name: string | undefined): boolean {
  if (!name || !FIELD_NAME.test(name)) return false;
  if (role === 'county' && COUNTY_NAME_FIELD.test(name)) return true;
  return !PRIVATE_FIELD.test(name);
}

/**
 * Guess a field map from an arbitrary ArcGIS layer's field list. Used when a
 * user adds a custom county/state parcel layer. Owner, address, value and similar fields are never mapped.
 */
export function guessFieldMap(fieldNames: string[]): FieldMap {
  const find = (role: 'parcelId' | 'acres' | 'county', ...patterns: RegExp[]) => {
    const ok = fieldNames.filter((n) => safeCustomField(role, n));
    for (const p of patterns) {
      const hit = ok.find((n) => p.test(n.toLowerCase()));
      if (hit) return hit;
    }
    return undefined;
  };
  return {
    acres: find('acres', /gis_?acres?/, /^acres?$/, /calc_?acre/, /acre/),
    parcelId: find('parcelId', /^parcel_?id$/, /^pin$/, /^parno$/, /^apn$/, /parcel/, /^prop_?id/),
    county: find('county', /^county(_?name)?$/, /^cnty_?name/, /^coname/),
  };
}

/**
 * A user-added source as the app may use it, whatever was stored or restored from a backup:
 * always a private-parcel layer (so it is property lines only), with only safe fields mapped.
 */
export function sanitizeCustomSource(raw: unknown): DataSource | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as DataSource;
  if (typeof s.id !== 'string' || !s.id) return null;
  if (BUILTIN_SOURCES.some((b) => b.id === s.id)) return null; // can't stand in for a built-in source
  const f = (s.fields && typeof s.fields === 'object' ? s.fields : {}) as FieldMap;
  const keep = (role: 'parcelId' | 'acres' | 'county', v: unknown) => (typeof v === 'string' && safeCustomField(role, v) ? v : undefined);
  const fields: FieldMap = {};
  const parcelId = keep('parcelId', f.parcelId);
  const acres = keep('acres', f.acres);
  const sqft = keep('acres', f.sqft);
  const county = keep('county', f.county);
  if (parcelId) fields.parcelId = parcelId;
  if (acres) fields.acres = acres;
  if (sqft) fields.sqft = sqft;
  if (county) fields.county = county;
  const { extraFields: _e, publicManager: _m, publicClass: _c, publicAccess: _a, protocol: _p, ...rest } = s;
  const bbox = Array.isArray(s.bbox) && s.bbox.length === 4 && s.bbox.every((v) => typeof v === 'number' && Number.isFinite(v)) ? s.bbox : ([0, 0, 0, 0] as Bbox);
  return {
    ...rest,
    name: typeof s.name === 'string' ? s.name : s.id,
    url: typeof s.url === 'string' ? s.url : '',
    coverage: typeof s.coverage === 'string' ? s.coverage : 'Custom',
    attribution: typeof s.attribution === 'string' ? s.attribution : '',
    bbox,
    kind: 'parcel',
    fields,
    idField: typeof s.idField === 'string' && FIELD_NAME.test(s.idField) ? s.idField : undefined,
    recordLinkField: typeof s.recordLinkField === 'string' && FIELD_NAME.test(s.recordLinkField) ? s.recordLinkField : undefined,
    custom: true,
  };
}

/** Guess the field holding a link to the parcel's official record, if the layer has one. */
export function guessRecordLinkField(fieldNames: string[]): string | undefined {
  return fieldNames.find((n) => /^(url|link|web_?link|record_?(url|link)|link_.*|.*_link|.*webadr)$/i.test(n));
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
