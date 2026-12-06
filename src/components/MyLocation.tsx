import { GeoJSONSource, Layer, Marker } from '@maplibre/maplibre-react-native';
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useHeading, type MyLocation } from '../hooks/useMyLocation';
import { circlePolygon } from '../lib/geo';

const BLUE = '#1a73e8';

/**
 * "You are here": a blue dot with a white ring, a light-blue circle showing GPS accuracy
 * (scales with the map), and an arrow showing which way the phone faces when it has a compass.
 */
export const MyLocationIndicator = memo(function MyLocationIndicator({
  location,
  mapBearing,
  onPress,
}: {
  location: MyLocation;
  mapBearing: number;
  onPress?: () => void;
}) {
  const heading = useHeading(true);
  const accuracy = Math.min(location.accuracy ?? 0, 2000);
  return (
    <>
      {accuracy > 3 ? (
        <GeoJSONSource id="my-accuracy" data={{ type: 'Feature', properties: {}, geometry: circlePolygon(location.coord, accuracy) }}>
          <Layer id="my-accuracy-fill" type="fill" paint={{ 'fill-color': BLUE, 'fill-opacity': 0.12 }} />
          <Layer id="my-accuracy-line" type="line" paint={{ 'line-color': BLUE, 'line-opacity': 0.35, 'line-width': 1 }} />
        </GeoJSONSource>
      ) : null}
      <Marker id="my-location" lngLat={location.coord} anchor="center" onPress={onPress}>
        <View style={styles.wrap} collapsable={false} accessibilityLabel="Your location">
          {heading !== null ? (
            // marker views don't rotate with the map, so subtract the map's rotation
            <View style={[styles.arrowWrap, { transform: [{ rotate: `${heading - mapBearing}deg` }] }]}>
              <View style={styles.arrow} />
            </View>
          ) : null}
          <View style={styles.dot} />
        </View>
      </Marker>
    </>
  );
});

const styles = StyleSheet.create({
  wrap: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  arrowWrap: { position: 'absolute', width: 44, height: 44, alignItems: 'center' },
  arrow: {
    width: 0,
    height: 0,
    borderLeftWidth: 8,
    borderRightWidth: 8,
    borderBottomWidth: 13,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderBottomColor: BLUE,
  },
  dot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: BLUE,
    borderWidth: 3,
    borderColor: '#fff',
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
  },
});
