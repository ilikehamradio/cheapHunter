import { GeoJSONSource, Layer, Marker } from '@maplibre/maplibre-react-native';
import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LABEL_FONT } from '../lib/basemaps';
import { destination } from '../lib/geo';
import { iconFor, type Shape, type Waypoint } from '../lib/markups';
import { LAND_COLORS } from '../lib/publicLand';
import { Icon } from './ui';

const publicColor: any = ['match', ['get', 'cls'], ...Object.entries(LAND_COLORS).flatMap(([k, v]) => [k, v]), LAND_COLORS.other];

const contactColor: any = [
  'match', ['get', 'contact'],
  'granted', '#2e7d32',
  'denied', '#c62828',
  'pending', '#fb8c00',
  'letter', '#1e88e5',
  'called', '#8e24aa',
  '#ff6f00',
];

export const LandLayers = memo(function LandLayers({
  fc, selectedKey, showLabels, parcelOpacity, showContacts,
}: { fc: GeoJSON.FeatureCollection; selectedKey: string | null; showLabels: boolean; parcelOpacity: number; showContacts: boolean }) {
  return (
    <GeoJSONSource id="land" data={fc}>
      <Layer
        id="public-fill"
        type="fill"
        filter={['==', ['get', 'kind'], 'public']}
        paint={{ 'fill-color': publicColor, 'fill-opacity': 0.38 }}
      />
      {/* Native MapLibre can't vary line-dasharray per feature, so closed land gets its own dashed layer. */}
      <Layer
        id="public-line"
        type="line"
        filter={['all', ['==', ['get', 'kind'], 'public'], ['!=', ['get', 'access'], 'XA']]}
        paint={{ 'line-color': publicColor, 'line-width': 1.6 }}
      />
      <Layer
        id="public-line-closed"
        type="line"
        filter={['all', ['==', ['get', 'kind'], 'public'], ['==', ['get', 'access'], 'XA']]}
        paint={{ 'line-color': publicColor, 'line-width': 1.6, 'line-dasharray': [2, 2] }}
      />
      <Layer
        id="parcel-fill"
        type="fill"
        filter={['==', ['get', 'kind'], 'parcel']}
        paint={{
          'fill-color': showContacts ? contactColor : '#ff6f00',
          'fill-opacity': showContacts
            ? ['case', ['!=', ['get', 'contact'], ''], 0.35, parcelOpacity]
            : parcelOpacity,
        }}
      />
      <Layer
        id="parcel-line"
        type="line"
        filter={['==', ['get', 'kind'], 'parcel']}
        paint={{ 'line-color': '#ff3d00', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.6, 16, 1.8], 'line-opacity': 0.9 }}
      />
      <Layer
        id="selected-line"
        type="line"
        filter={['==', ['get', 'key'], selectedKey ?? '__none__']}
        paint={{ 'line-color': '#ffeb3b', 'line-width': 4 }}
      />
      {showLabels ? (
        <Layer
          id="parcel-labels"
          type="symbol"
          minzoom={14.5}
          filter={['==', ['get', 'kind'], 'parcel']}
          layout={{
            'text-field': ['concat', ['get', 'owner'], '\n', ['to-string', ['get', 'acres']], ' ac'],
            'text-font': LABEL_FONT,
            'text-size': 11,
            'text-max-width': 9,
            'symbol-placement': 'point',
            'text-allow-overlap': false,
            'text-padding': 4,
          }}
          paint={{ 'text-color': '#ffffff', 'text-halo-color': '#3a1f00', 'text-halo-width': 1.4 }}
        />
      ) : null}
      {showLabels ? (
        <Layer
          id="public-labels"
          type="symbol"
          minzoom={10.5}
          filter={['==', ['get', 'kind'], 'public']}
          layout={{
            'text-field': ['get', 'owner'],
            'text-font': LABEL_FONT,
            'text-size': 12,
            'text-max-width': 10,
            'text-padding': 30,
          }}
          paint={{ 'text-color': '#10301a', 'text-halo-color': '#ffffff', 'text-halo-width': 1.5 }}
        />
      ) : null}
    </GeoJSONSource>
  );
});

export const TrackLayer = memo(function TrackLayer({ fc }: { fc: GeoJSON.FeatureCollection }) {
  return (
    <GeoJSONSource id="tracks" data={fc}>
      <Layer id="tracks-casing" type="line" paint={{ 'line-color': '#ffffff', 'line-width': 5, 'line-opacity': 0.8 }} layout={{ 'line-join': 'round', 'line-cap': 'round' }} />
      <Layer id="tracks-line" type="line" paint={{ 'line-color': ['get', 'color'], 'line-width': 3 }} layout={{ 'line-join': 'round', 'line-cap': 'round' }} />
    </GeoJSONSource>
  );
});

export const ShapeLayer = memo(function ShapeLayer({ shapes }: { shapes: Shape[] }) {
  const fc: GeoJSON.FeatureCollection = {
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
  return (
    <GeoJSONSource id="shapes" data={fc}>
      <Layer id="shapes-fill" type="fill" filter={['==', ['geometry-type'], 'Polygon']} paint={{ 'fill-color': ['get', 'color'], 'fill-opacity': 0.2 }} />
      <Layer id="shapes-line" type="line" paint={{ 'line-color': ['get', 'color'], 'line-width': 2.5, 'line-dasharray': [3, 1.5] }} />
      <Layer
        id="shapes-label"
        type="symbol"
        layout={{ 'text-field': ['get', 'name'], 'text-font': LABEL_FONT, 'text-size': 12, 'symbol-placement': 'point' }}
        paint={{ 'text-color': '#ffffff', 'text-halo-color': '#5d4300', 'text-halo-width': 1.4 }}
      />
    </GeoJSONSource>
  );
});

export function MeasureLayer({ points, polygon }: { points: [number, number][]; polygon: boolean }) {
  const features: GeoJSON.Feature[] = points.map((p) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } }));
  if (points.length >= 2) {
    features.push({
      type: 'Feature',
      properties: {},
      geometry: polygon && points.length >= 3
        ? { type: 'Polygon', coordinates: [[...points, points[0]]] }
        : { type: 'LineString', coordinates: points },
    });
  }
  return (
    <GeoJSONSource id="measure" data={{ type: 'FeatureCollection', features }}>
      <Layer id="measure-fill" type="fill" filter={['==', ['geometry-type'], 'Polygon']} paint={{ 'fill-color': '#00e5ff', 'fill-opacity': 0.18 }} />
      <Layer id="measure-line" type="line" filter={['!=', ['geometry-type'], 'Point']} paint={{ 'line-color': '#00e5ff', 'line-width': 3 }} />
      <Layer id="measure-pts" type="circle" filter={['==', ['geometry-type'], 'Point']} paint={{ 'circle-radius': 6, 'circle-color': '#ffffff', 'circle-stroke-color': '#00b8d4', 'circle-stroke-width': 3 }} />
    </GeoJSONSource>
  );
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

export function ScentConeLayer({ feature }: { feature: GeoJSON.Feature }) {
  return (
    <GeoJSONSource id="scent" data={feature}>
      <Layer id="scent-fill" type="fill" paint={{ 'fill-color': '#ff1744', 'fill-opacity': 0.22 }} />
      <Layer id="scent-line" type="line" paint={{ 'line-color': '#ff1744', 'line-width': 1.5, 'line-dasharray': [2, 2] }} />
    </GeoJSONSource>
  );
}

export const WaypointMarkers = memo(function WaypointMarkers({ waypoints, onPress }: { waypoints: Waypoint[]; onPress: (w: Waypoint) => void }) {
  return (
    <>
      {waypoints.map((w) => {
        const ic = iconFor(w.icon);
        return (
          <Marker key={w.id} id={w.id} lngLat={[w.lon, w.lat]} anchor="bottom" onPress={() => onPress(w)}>
            <View style={styles.pinWrap} collapsable={false}>
              <View style={[styles.pin, { backgroundColor: w.color || ic.color }]}>
                <Icon name={ic.icon as any} size={16} color="#fff" />
              </View>
              <Text style={styles.pinLabel} numberOfLines={1}>{w.name}</Text>
            </View>
          </Marker>
        );
      })}
    </>
  );
});

const styles = StyleSheet.create({
  pinWrap: { alignItems: 'center' },
  pin: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#fff', elevation: 3, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 2, shadowOffset: { width: 0, height: 1 } },
  pinLabel: { marginTop: 2, maxWidth: 110, fontSize: 10, fontWeight: '700', color: '#fff', textShadowColor: '#000', textShadowRadius: 3, textShadowOffset: { width: 0, height: 0 } },
});
