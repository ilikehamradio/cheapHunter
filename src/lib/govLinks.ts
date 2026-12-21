/**
 * Who owns this land? Cheap Hunter never keeps or shows owner information from land records: a parcel's button opens the
 * official government record (county assessor or state parcel viewer) in the phone's browser instead.
 */
import type { FeatureRow } from './db';
import type { DataSource } from './sources';

export type GovLink = {
  /** 'parcel' opens the parcel's own record; 'map' a viewer centered on it; 'directory' a list of county offices. */
  kind: 'parcel' | 'map' | 'directory';
  /** Placeholders: {id} parcel ID, {county}, {countySlug} (lower case, letters only), {lat}, {lon}. */
  template: string;
  /** Per-county templates (matched on the county name, case-insensitive), used instead of `template`. */
  countyTemplates?: Record<string, string>;
  label: string;
  /** Who runs the site, e.g. "NC Department of Revenue". */
  site: string;
};

/** Per-source official lookups, for sources whose data has no record link of its own. */
export const GOV_LINKS: Record<string, GovLink> = {
  nc: { kind: 'map', label: 'NC parcel viewer', site: 'NC OneMap', template: 'https://experience.arcgis.com/experience/268c396eb28b445b9a188e2097429c5d/#widget_6=center:{lon}%2C{lat}%2C4326,level:17' },
  tx: { kind: 'directory', label: 'County appraisal district', site: 'Texas Comptroller', template: 'https://comptroller.texas.gov/taxes/property-tax/county-directory/{countySlug}.php' },
  fl: { kind: 'map', label: 'Florida statewide parcels', site: 'Florida Geographic Information Office', template: 'https://www.floridagio.gov/datasets/efa909d6b1c841d298b0a649e7f71cf2_0/explore?location={lat},{lon},17' },
  ar: { kind: 'map', label: 'Arkansas parcel viewer', site: 'Arkansas GIS Office', template: 'https://agio.maps.arcgis.com/apps/mapviewer/index.html?webmap=81960b350dc04284b35046e6a54ed5b2&center={lon},{lat}&level=17' },
  nj: { kind: 'directory', label: 'NJ county boards of taxation', site: 'New Jersey Courts', template: 'https://www.njcourts.gov/self-help/tax-court/county-boards' },
  wi: { kind: 'map', label: 'Wisconsin parcel viewer', site: 'Wisconsin State Cartographer’s Office', template: 'https://maps.sco.wisc.edu/Parcels/#widget_6=center:{lon}%2C{lat}%2C4326,level:17' },
  mt: { kind: 'parcel', label: 'Montana Cadastral record', site: 'Montana State Library', template: 'https://svc.mt.gov/msl/cadastral/?geocode={id}' },
  vt: { kind: 'map', label: 'Vermont parcel viewer', site: 'VCGI', template: 'https://experience.arcgis.com/experience/b5a5cc7663c84761a305f70b913e1a60/#widget_23=center:{lon}%2C{lat}%2C4326,level:17&widget_51=center:{lon}%2C{lat}%2C4326,level:17' },
  wv: { kind: 'parcel', label: 'WV Property Viewer record', site: 'WV GIS Technical Center', template: 'https://mapwv.gov/parcel/?pid={id}' },
  ms: { kind: 'map', label: 'Mississippi parcel viewer', site: 'MARIS', template: 'https://gis.mississippi.edu/portal/apps/webappviewer/index.html?id=c5b7504058d34b0d827c17aec558f8ab&center={lon},{lat}&level=17' },
  ct: { kind: 'map', label: 'CT parcel viewer', site: 'CT GIS Office', template: 'https://experience.arcgis.com/experience/068a00e313bf439a8753838234fd517f/#widget_1=center:{lon}%2C{lat}%2C4326,level:17' },
  ma: { kind: 'map', label: 'Massachusetts property map', site: 'MassGIS', template: 'https://experience.arcgis.com/experience/d72761ca66c44a6bb51e030c569e4f72/#widget_21=center:{lon}%2C{lat}%2C4326,level:17&widget_88=center:{lon}%2C{lat}%2C4326,level:17' },
  ny: { kind: 'map', label: 'NYS tax parcels', site: 'NYS GIS Program Office', template: 'https://data.gis.ny.gov/datasets/8af5cef967f8474a9f262684b8908737_1/explore?location={lat},{lon},17' },
  mn: { kind: 'map', label: 'Minnesota parcels', site: 'MnGeo', template: 'https://gis.data.mn.gov/datasets/69148d3959194a05a23964cc60f6517b_0/explore?location={lat},{lon},17' },
  id: { kind: 'map', label: 'Idaho parcel viewer', site: 'State of Idaho ITS', template: 'https://experience.arcgis.com/experience/cc1d9d013e584c89b448344723504b29/#widget_1=center:{lon}%2C{lat}%2C4326,level:17' },
  va: { kind: 'directory', label: 'Virginia local governments', site: 'Virginia.gov', template: 'https://www.virginia.gov/local-government/' },
  in: { kind: 'directory', label: 'Indiana county assessors', site: 'Indiana DLGF', template: 'https://www.in.gov/dlgf/local-officials/assessors' },
  nd: { kind: 'directory', label: 'ND county tax directors', site: 'ND Office of State Tax Commissioner', template: 'https://www.tax.nd.gov/sites/www/files/documents/misc-discuss-folder/directors-of-tax-equalization-and-city-assessors.pdf' },
  nh: { kind: 'map', label: 'NH parcel map', site: 'NH GRANIT', template: 'https://experience.arcgis.com/experience/148ee63e49394146b8d3f2aeaa2400c4/#widget_18=center:{lon}%2C{lat}%2C4326,level:17&widget_266=center:{lon}%2C{lat}%2C4326,level:17' },
  me: { kind: 'map', label: 'Maine parcel viewer', site: 'Maine Office of GIS', template: 'https://experience.arcgis.com/experience/18624ccc40634e57b02d25062c249419/#widget_6=center:{lon}%2C{lat}%2C4326,level:17' },
  de: {
    kind: 'parcel',
    label: 'County property record',
    site: 'Delaware county',
    template: 'https://property.sussexcountyde.gov/PT/Datalets/Datalet.aspx?mode=profileall&UseSearch=no&pin={id}',
    countyTemplates: {
      'New Castle': 'https://www3.newcastlede.gov/parcel/Details/Default.aspx?ParcelNum={id}',
      // Kent's record pages use a different parcel number format: open its property search
      Kent: 'https://kcpms.kentcountyde.gov/propertysearch/propertyinfopanel/',
      Sussex: 'https://property.sussexcountyde.gov/PT/Datalets/Datalet.aspx?mode=profileall&UseSearch=no&pin={id}',
    },
  },
};

export type OfficialLookup = { label: string; url: string; kind: GovLink['kind']; site?: string };

function centerOf(f: FeatureRow): [number, number] {
  return [(f.minx + f.maxx) / 2, (f.miny + f.maxy) / 2];
}

/** The official government page for a parcel, or null when there is none. */
export function officialLookup(f: FeatureRow, src: DataSource | null): OfficialLookup | null {
  if (!src || f.kind !== 'parcel') return null;
  if (src.recordLinkField && f.attrs) {
    try {
      const url = JSON.parse(f.attrs)[src.recordLinkField];
      if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
        return { label: src.recordLinkLabel ?? 'Official parcel record', url, kind: 'parcel' };
      }
    } catch {
      /* fall through */
    }
  }
  const g = GOV_LINKS[src.id];
  if (!g) return null;
  const byCounty = g.countyTemplates && f.county
    ? Object.entries(g.countyTemplates).find(([c]) => c.toLowerCase() === f.county!.trim().toLowerCase())?.[1]
    : undefined;
  if (g.countyTemplates && !byCounty) return null;
  const template = byCounty ?? g.template;
  if (template.includes('{id}') && !f.parcel_no) return null;
  if (/\{county(Slug)?\}/.test(template) && !f.county) return null;
  const [lon, lat] = centerOf(f);
  const url = template
    .replace(/\{id\}/g, encodeURIComponent(f.parcel_no ?? ''))
    .replace(/\{countySlug\}/g, (f.county ?? '').toLowerCase().replace(/[^a-z]/g, ''))
    .replace(/\{county\}/g, encodeURIComponent(f.county ?? ''))
    .replace(/\{lat\}/g, lat.toFixed(6))
    .replace(/\{lon\}/g, lon.toFixed(6));
  return { label: g.label, url, kind: g.kind, site: g.site };
}
