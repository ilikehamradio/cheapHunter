/**
 * App overlay sources + layers on a maplibre-gl map: land ownership, saved shapes,
 * tracks, scent cone, navigation line, measure tool and GPS accuracy circle.
 * Sources are created once (empty) and updated with setData.
 */
import type { ExpressionSpecification, GeoJSONSource, LayerSpecification, Map as MlMap } from 'maplibre-gl';
import { LABEL_FONT } from '../lib/basemaps';
import { destination } from '../lib/geo';
import { LAND_COLORS } from '../lib/publicLand';
import { coneLength, facingCone, previewConeLength } from '../lib/facing';
import type { Shape } from '../lib/markups';

export const EMPTY_FC: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
export const NAV_COLOR = '#ff6d00';
const BLUE = '#1a73e8';

const publicColor = ['match', ['get', 'cls'], ...Object.entries(LAND_COLORS).flatMap(([k, v]) => [k, v]), LAND_COLORS.other] as unknown as ExpressionSpecification;

const contactColor: ExpressionSpecification = [
  'match', ['get', 'contact'],
  'granted', '#2e7d32',
  'denied', '#c62828',
  'pending', '#fb8c00',
  'letter', '#1e88e5',
  'called', '#8e24aa',
  '#ff6f00',
];

const FACING_LAYERS = ['facing-fill', 'facing-edge-casing', 'facing-edge', 'facing-axis-casing', 'facing-axis'] as const;

// 'labels': the area labels' points (public land names, saved shapes' names), placed on the clear map (labelAnchors.ts)
export const SOURCES = ['land', 'shapes', 'labels', 'tracks', 'facing', 'scent', 'nav', 'measure', 'my-accuracy'] as const;
export type OverlaySource = (typeof SOURCES)[number];

/** Layer groups, so a whole overlay can be shown/hidden at once. */
export const GROUPS = {
  land: ['public-fill', 'public-hit', 'public-line', 'public-line-closed', 'parcel-fill', 'parcel-line', 'selected-line', 'parcel-labels', 'public-labels'],
  labels: ['parcel-labels', 'public-labels'],
  shapes: ['shapes-fill', 'shapes-line', 'shapes-label'],
  tracks: ['tracks-casing', 'tracks-line'],
  facing: FACING_LAYERS,
} as const;

function layers(): LayerSpecification[] {
  return [
    // shading comes from merged areas (lib/landShade.ts) so overlapping records don't stack
    { id: 'public-fill', type: 'fill', source: 'land', filter: ['==', ['get', 'kind'], 'public-shade'], paint: { 'fill-color': publicColor, 'fill-opacity': 0.38 } },
    // invisible: what a tap hits (the actual records)
    { id: 'public-hit', type: 'fill', source: 'land', filter: ['==', ['get', 'kind'], 'public'], paint: { 'fill-color': '#000', 'fill-opacity': 0 } },
    // dashed outline for land closed to the public
    { id: 'public-line', type: 'line', source: 'land', filter: ['all', ['==', ['get', 'kind'], 'public'], ['!=', ['get', 'access'], 'XA']], paint: { 'line-color': publicColor, 'line-width': 1.6 } },
    { id: 'public-line-closed', type: 'line', source: 'land', filter: ['all', ['==', ['get', 'kind'], 'public'], ['==', ['get', 'access'], 'XA']], paint: { 'line-color': publicColor, 'line-width': 1.6, 'line-dasharray': [2, 2] } },
    { id: 'parcel-fill', type: 'fill', source: 'land', filter: ['==', ['get', 'kind'], 'parcel'], paint: { 'fill-color': contactColor, 'fill-opacity': 0.15 } },
    {
      id: 'parcel-line', type: 'line', source: 'land', filter: ['==', ['get', 'kind'], 'parcel'],
      paint: { 'line-color': '#ff3d00', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.6, 16, 1.8], 'line-opacity': 0.9 },
    },
    { id: 'selected-line', type: 'line', source: 'land', filter: ['==', ['get', 'key'], '__none__'], paint: { 'line-color': '#ffeb3b', 'line-width': 4 } },
    {
      id: 'parcel-labels', type: 'symbol', source: 'land', minzoom: 14.5, filter: ['==', ['get', 'kind'], 'parcel'],
      layout: {
        // acreage only: the app never shows who owns private land
        'text-field': ['concat', ['to-string', ['get', 'acres']], ' ac'],
        'text-font': LABEL_FONT, 'text-size': 11, 'text-max-width': 9, 'symbol-placement': 'point', 'text-allow-overlap': false, 'text-padding': 4,
      },
      paint: { 'text-color': '#ffffff', 'text-halo-color': '#3a1f00', 'text-halo-width': 1.4 },
    },
    {
      // one point per name, set where the label fits on the clear map (MapPage layoutAreaLabels)
      id: 'public-labels', type: 'symbol', source: 'labels', minzoom: 10.5, filter: ['==', ['get', 'kind'], 'public'],
      layout: { 'text-field': ['get', 'name'], 'text-font': LABEL_FONT, 'text-size': 12, 'text-max-width': 10, 'text-padding': 30 },
      paint: { 'text-color': '#10301a', 'text-halo-color': '#ffffff', 'text-halo-width': 1.5 },
    },

    { id: 'shapes-fill', type: 'fill', source: 'shapes', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.2 } },
    { id: 'shapes-line', type: 'line', source: 'shapes', paint: { 'line-color': ['get', 'color'], 'line-width': 2.5, 'line-dasharray': [3, 1.5] } },
    {
      id: 'shapes-label', type: 'symbol', source: 'labels', filter: ['==', ['get', 'kind'], 'shape'],
      layout: { 'text-field': ['get', 'name'], 'text-font': LABEL_FONT, 'text-size': 12, 'text-max-width': 10, 'symbol-placement': 'point' },
      paint: { 'text-color': '#ffffff', 'text-halo-color': '#5d4300', 'text-halo-width': 1.4 },
    },

    { id: 'tracks-casing', type: 'line', source: 'tracks', paint: { 'line-color': '#ffffff', 'line-width': 5, 'line-opacity': 0.8 }, layout: { 'line-join': 'round', 'line-cap': 'round' } },
    { id: 'tracks-line', type: 'line', source: 'tracks', paint: { 'line-color': ['get', 'color'], 'line-width': 3 }, layout: { 'line-join': 'round', 'line-cap': 'round' } },

    ...facingLayers(),

    { id: 'scent-fill', type: 'fill', source: 'scent', paint: { 'fill-color': '#ff1744', 'fill-opacity': 0.22 } },
    { id: 'scent-line', type: 'line', source: 'scent', paint: { 'line-color': '#ff1744', 'line-width': 1.5, 'line-dasharray': [2, 2] } },

    { id: 'nav-line-casing', type: 'line', source: 'nav', filter: ['==', ['get', 'kind'], 'line'], paint: { 'line-color': '#ffffff', 'line-width': 6, 'line-opacity': 0.8 } },
    { id: 'nav-line', type: 'line', source: 'nav', filter: ['==', ['get', 'kind'], 'line'], paint: { 'line-color': NAV_COLOR, 'line-width': 3.5, 'line-dasharray': [2, 1.5] } },
    {
      id: 'nav-target', type: 'circle', source: 'nav', filter: ['==', ['get', 'kind'], 'target'],
      paint: { 'circle-radius': 22, 'circle-color': NAV_COLOR, 'circle-opacity': 0.15, 'circle-stroke-color': NAV_COLOR, 'circle-stroke-width': 2.5 },
    },

    { id: 'measure-fill', type: 'fill', source: 'measure', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#00e5ff', 'fill-opacity': 0.18 } },
    { id: 'measure-line', type: 'line', source: 'measure', filter: ['!=', ['geometry-type'], 'Point'], paint: { 'line-color': '#00e5ff', 'line-width': 3 } },
    {
      id: 'measure-pts', type: 'circle', source: 'measure', filter: ['==', ['geometry-type'], 'Point'],
      paint: { 'circle-radius': 6, 'circle-color': '#ffffff', 'circle-stroke-color': '#00b8d4', 'circle-stroke-width': 3 },
    },

    { id: 'my-accuracy-fill', type: 'fill', source: 'my-accuracy', paint: { 'fill-color': BLUE, 'fill-opacity': 0.12 } },
    { id: 'my-accuracy-line', type: 'line', source: 'my-accuracy', paint: { 'line-color': BLUE, 'line-opacity': 0.35, 'line-width': 1 } },
  ];
}

export function installOverlays(map: MlMap) {
  for (const id of SOURCES) if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: EMPTY_FC });
  for (const l of layers()) if (!map.getLayer(l.id)) map.addLayer(l);
}

export function setData(map: MlMap, id: OverlaySource, data: GeoJSON.FeatureCollection | GeoJSON.Feature) {
  (map.getSource(id) as GeoJSONSource | undefined)?.setData(data);
}

export function setVisible(map: MlMap, ids: readonly string[], visible: boolean) {
  for (const id of ids) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
}

/** Land styling that depends on settings and the current selection. */
export function styleLand(map: MlMap, o: { selectedKey: string | null; showLabels: boolean; parcelOpacity: number; showContacts: boolean }) {
  map.setFilter('selected-line', ['==', ['get', 'key'], o.selectedKey ?? '__none__']);
  map.setPaintProperty('parcel-fill', 'fill-color', o.showContacts ? contactColor : '#ff6f00');
  map.setPaintProperty(
    'parcel-fill',
    'fill-opacity',
    o.showContacts ? ['case', ['!=', ['get', 'contact'], ''], 0.35, o.parcelOpacity] : o.parcelOpacity,
  );
  setVisible(map, GROUPS.labels, o.showLabels);
}

export function shapesGeoJSON(shapes: Shape[]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: shapes.map((sh) => ({
      type: 'Feature',
      properties: { color: sh.color, name: sh.name },
      geometry:
        sh.type === 'polygon'
          ? { type: 'Polygon', coordinates: [[...sh.coords, sh.coords[0]]] }
          : { type: 'LineString', coordinates: sh.coords },
    })),
  };
}

export function measureGeoJSON(points: [number, number][], polygon: boolean): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = points.map((p) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } }));
  if (points.length >= 2) {
    features.push({
      type: 'Feature',
      properties: {},
      geometry: polygon && points.length >= 3 ? { type: 'Polygon', coordinates: [[...points, points[0]]] } : { type: 'LineString', coordinates: points },
    });
  }
  return { type: 'FeatureCollection', features };
}

export function navGeoJSON(from: [number, number], to: [number, number]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: { kind: 'line' }, geometry: { type: 'LineString', coordinates: [from, to] } },
      { type: 'Feature', properties: { kind: 'target' }, geometry: { type: 'Point', coordinates: to } },
    ],
  };
}

/** Downwind scent cone — where your scent travels from a stand. */
export function scentConePolygon(origin: [number, number], windFromDeg: number, lengthM: number, windMph: number): GeoJSON.Feature {
  const toward = (windFromDeg + 180) % 360;
  // lighter wind = wider, more swirly cone
  const half = windMph < 4 ? 40 : windMph < 10 ? 25 : 15;
  const ring: [number, number][] = [origin];
  for (let a = -half; a <= half; a += 5) ring.push(destination(origin, lengthM, toward + a));
  ring.push(origin);
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } };
}

// ---------------------------------------------------------------- spots' field-of-view cones


/** The selected (or being adjusted) spot's cone: safety yellow, over a dark casing. */
export const FOCUS_CONE = '#ffd600';
/** Casing under every cone edge and center line: dark, so the lines read on pale topo tans as well as imagery. */
export const CONE_CASING = '#111111';

/**
 * A spot's field of view: the cone (its angle is the field of view, its length a fixed distance on the ground at
 * map scale, see facing.ts) and a bold center line along the way it faces. `source` lets the mini map reuse them.
 *
 * Every edge and center line is a light line on a dark casing, so one of the two always stands out (3:1 or better)
 * on imagery greens and browns and on topo tans alike. A cone with `focus` (the selected spot, or the one being
 * adjusted; `focusAll`: every cone, as in the spot page's mini map) is safety yellow, wider and more opaque; the
 * others keep their spot's color as a lighter fill with white edges.
 */
export function facingLayers(source = 'facing', prefix = 'facing', focusAll = false): LayerSpecification[] {
  const isCone: ExpressionSpecification = ['==', ['get', 'kind'], 'cone'];
  const isAxis: ExpressionSpecification = ['==', ['get', 'kind'], 'axis'];
  const focus: ExpressionSpecification = focusAll ? ['literal', true] : ['==', ['get', 'focus'], true];
  const pick = (yes: unknown, no: unknown) => ['case', focus, yes, no] as unknown as ExpressionSpecification;
  return [
    { id: `${prefix}-fill`, type: 'fill', source, filter: isCone, paint: { 'fill-color': pick(FOCUS_CONE, ['get', 'color']), 'fill-opacity': pick(0.32, 0.3) } },
    { id: `${prefix}-edge-casing`, type: 'line', source, filter: isCone, paint: { 'line-color': CONE_CASING, 'line-width': pick(5, 3.5), 'line-opacity': pick(0.85, 0.7) }, layout: { 'line-join': 'round' } },
    { id: `${prefix}-edge`, type: 'line', source, filter: isCone, paint: { 'line-color': pick(FOCUS_CONE, '#ffffff'), 'line-width': pick(2.5, 1.5), 'line-opacity': 0.95 }, layout: { 'line-join': 'round' } },
    { id: `${prefix}-axis-casing`, type: 'line', source, filter: isAxis, paint: { 'line-color': CONE_CASING, 'line-width': pick(7.5, 5.5), 'line-opacity': pick(0.9, 0.75) }, layout: { 'line-cap': 'round' } },
    { id: `${prefix}-axis`, type: 'line', source, filter: isAxis, paint: { 'line-color': pick(FOCUS_CONE, '#ffffff'), 'line-width': pick(3.5, 2.5) }, layout: { 'line-cap': 'round' } },
  ];
}

/**
 * The cones of every spot that has a facing; with a spot selected (and still in the list), that spot's cone only, so
 * nearby spots' cones don't pile up over it. `zoom` (the map's): the selected cone then reaches at least
 * FOCUS_CONE_MIN_PX on screen, so a short camera cone still shows past the enlarged marker when the map stops short of
 * the zoom it would need (the basemap's detail runs out first, see focusMaxZoom).
 */
export function facingGeoJSON(
  spots: (Parameters<typeof facingCone>[0] & { id?: string })[],
  selectedId?: string | null,
  zoom?: number,
): GeoJSON.FeatureCollection {
  const only = selectedId ? spots.filter((s) => s.id === selectedId) : [];
  if (!only.length) return { type: 'FeatureCollection', features: spots.flatMap((s) => facingCone(s)) };
  const s = only[0];
  const length = zoom === undefined ? coneLength(s.icon) : previewConeLength(coneLength(s.icon), s.lat, zoom, FOCUS_CONE_MIN_PX);
  // the selected spot's cone is drawn in the focus style (facingLayers)
  return { type: 'FeatureCollection', features: facingCone(s, length).map((f) => ({ ...f, properties: { ...f.properties, focus: true } })) };
}

/** The selected spot's cone is never shorter on screen than this: well past the enlarged, ringed marker (about 24 px). */
export const FOCUS_CONE_MIN_PX = 60;
