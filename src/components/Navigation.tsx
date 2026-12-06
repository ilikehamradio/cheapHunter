import { GeoJSONSource, Layer } from '@maplibre/maplibre-react-native';
import { Alert, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useHeading } from '../hooks/useMyLocation';
import { formatDistance, formatYards } from '../lib/geo';
import { externalMapUrl, formatEta, navState, TRAVEL_MODES, turnHint, type NavTarget } from '../lib/navigation';
import { useSettings } from '../lib/settings';
import { C, Icon } from './ui';

const NAV_COLOR = '#ff6d00';

/** Road directions in the phone's default map app (Waze, Organic Maps, Google Maps, …). */
export function openInMapApp(target: NavTarget) {
  Linking.openURL(externalMapUrl(target.coord, target.name, target.mode, Platform.OS)).catch(() =>
    Alert.alert('No map app found', 'Install a map app (Organic Maps, OsmAnd, Waze, Google Maps…) to get road directions.'),
  );
}

/** Dashed line from your position to the target, plus a target ring. */
export function NavLine({ from, target }: { from: [number, number]; target: NavTarget }) {
  const fc: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: { kind: 'line' }, geometry: { type: 'LineString', coordinates: [from, target.coord] } },
      { type: 'Feature', properties: { kind: 'target' }, geometry: { type: 'Point', coordinates: target.coord } },
    ],
  };
  return (
    <GeoJSONSource id="nav" data={fc}>
      <Layer id="nav-line-casing" type="line" filter={['==', ['get', 'kind'], 'line']} paint={{ 'line-color': '#ffffff', 'line-width': 6, 'line-opacity': 0.8 }} />
      <Layer id="nav-line" type="line" filter={['==', ['get', 'kind'], 'line']} paint={{ 'line-color': NAV_COLOR, 'line-width': 3.5, 'line-dasharray': [2, 1.5] }} />
      <Layer
        id="nav-target"
        type="circle"
        filter={['==', ['get', 'kind'], 'target']}
        paint={{ 'circle-radius': 22, 'circle-color': NAV_COLOR, 'circle-opacity': 0.15, 'circle-stroke-color': NAV_COLOR, 'circle-stroke-width': 2.5 }}
      />
    </GeoJSONSource>
  );
}

/** Live guidance: distance, bearing, turn arrow, ETA; "Arrived" near the target. */
export function NavBanner({ me, target, onStop }: { me: [number, number] | null; target: NavTarget; onStop: () => void }) {
  const units = useSettings((s) => s.units);
  const heading = useHeading(true);
  const mode = TRAVEL_MODES[target.mode];

  if (!me) {
    return (
      <View style={st.banner}>
        <Icon name={mode.icon as any} size={22} color="#fff" />
        <Text style={[st.big, { flex: 1 }]} numberOfLines={1}>Waiting for GPS… → {target.name}</Text>
      </View>
    );
  }

  const s = navState(me, target, heading);
  if (s.arrived) {
    return (
      <View style={[st.banner, { backgroundColor: '#2e7d32' }]}>
        <Icon name="flag-checkered" size={26} color="#fff" />
        <View style={{ flex: 1 }}>
          <Text style={st.big}>Arrived</Text>
          <Text style={st.sub} numberOfLines={1}>{target.name}</Text>
        </View>
        <Pressable onPress={onStop} style={st.done}><Text style={st.doneText}>Done</Text></Pressable>
      </View>
    );
  }

  const distance = target.mode === 'walk' && s.distanceM < 1600 ? formatYards(s.distanceM) : formatDistance(s.distanceM, units);
  const hint = turnHint(s.relative);
  return (
    <View style={st.banner}>
      <View style={st.arrowBox}>
        {/* arrow points toward the target relative to the phone; without a compass it shows the compass bearing */}
        <View style={{ transform: [{ rotate: `${s.relative ?? s.bearing}deg` }] }}>
          <Icon name="arrow-up-bold" size={44} color="#fff" />
        </View>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={st.big}>{distance}</Text>
        <Text style={st.sub} numberOfLines={1}>
          {s.cardinal} {Math.round(s.bearing)}°{hint ? ` · ${hint}` : ''} · ~{formatEta(s.etaMin)}
        </Text>
        <Text style={st.sub} numberOfLines={1}>
          <Icon name={mode.icon as any} size={13} color="#ffe0b2" /> {target.name}
        </Text>
      </View>
    </View>
  );
}

/** Bottom bar while navigating: follow / map-app directions / End. Replaces the normal toolbar. */
export function NavControls({ target, following, onFollow, onEnd }: { target: NavTarget; following: boolean; onFollow: () => void; onEnd: () => void }) {
  return (
    <View style={st.controls}>
      <Pressable style={[st.ctrl, following && st.ctrlActive]} onPress={onFollow} accessibilityLabel={following ? 'Stop following' : 'Follow me'}>
        <Icon name={following ? 'navigation' : 'crosshairs-gps'} size={24} color="#fff" />
        <Text style={st.ctrlText}>{following ? 'Following' : 'Follow me'}</Text>
      </Pressable>
      <Pressable style={st.ctrl} onPress={() => openInMapApp(target)} accessibilityLabel="Directions in your map app">
        <Icon name="directions" size={24} color="#fff" />
        <Text style={st.ctrlText}>Map app</Text>
      </Pressable>
      <Pressable style={st.end} onPress={onEnd} accessibilityLabel="End navigation">
        <Icon name="close-circle" size={24} color="#fff" />
        <Text style={st.endText}>End</Text>
      </Pressable>
    </View>
  );
}

const st = StyleSheet.create({
  banner: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: NAV_COLOR, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 14, alignSelf: 'stretch', elevation: 6, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 6 },
  arrowBox: { width: 60, height: 60, borderRadius: 30, backgroundColor: 'rgba(0,0,0,0.18)', alignItems: 'center', justifyContent: 'center' },
  big: { color: '#fff', fontSize: 30, fontWeight: '800' },
  sub: { color: '#fff3e0', fontSize: 15, fontWeight: '600' },
  controls: { flexDirection: 'row', gap: 10, backgroundColor: C.dark, marginHorizontal: 10, borderRadius: 16, padding: 10 },
  ctrl: { flex: 1, alignItems: 'center', gap: 3, paddingVertical: 8, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.12)' },
  ctrlActive: { backgroundColor: '#1a73e8' },
  ctrlText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  end: { flex: 1.3, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 12, backgroundColor: '#c62828' },
  endText: { color: '#fff', fontSize: 17, fontWeight: '800' },
  gmaps: { padding: 6, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.18)' },
  done: { backgroundColor: '#fff', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8 },
  doneText: { color: C.ink, fontWeight: '700' },
});
