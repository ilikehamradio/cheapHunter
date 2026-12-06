import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { C, Chip, Empty, Icon, s } from '../components/ui';
import { distanceM, formatDistance, bearingDeg, degToCardinal } from '../lib/geo';
import { useMapBus } from '../lib/mapBus';
import { iconFor, listWaypoints, WAYPOINT_ICONS, type Waypoint } from '../lib/markups';
import { useSettings } from '../lib/settings';

export default function Waypoints() {
  const [items, setItems] = useState<Waypoint[]>([]);
  const [filter, setFilter] = useState<string | null>(null);
  const center = useMapBus((st) => st.center);
  const units = useSettings((st) => st.units);
  const flyTo = useMapBus((st) => st.flyTo);
  useFocusEffect(useCallback(() => { listWaypoints().then(setItems); }, []));

  const used = WAYPOINT_ICONS.filter((i) => items.some((w) => w.icon === i.id));
  const shown = filter ? items.filter((w) => w.icon === filter) : items;

  return (
    <View style={s.screen}>
      <FlatList
        data={shown}
        keyExtractor={(w) => w.id}
        ListHeaderComponent={
          <View>
            <Text style={[s.muted, { padding: 16, paddingBottom: 8 }]}>Long-press anywhere on the map to drop a waypoint. Distances are from the map center.</Text>
            {used.length > 1 ? (
              <View style={styles.filters}>
                <Chip label="All" active={!filter} onPress={() => setFilter(null)} />
                {used.map((i) => <Chip key={i.id} label={i.label} active={filter === i.id} onPress={() => setFilter(i.id)} color={i.color} />)}
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={<Empty icon="map-marker-plus-outline" title="No waypoints yet" body="Mark stands, cameras, scrapes, rubs, bedding, sign and harvests. Long-press the map to start." />}
        renderItem={({ item: w }) => {
          const ic = iconFor(w.icon);
          const d = distanceM(center, [w.lon, w.lat]);
          return (
            <Pressable style={styles.row} onPress={() => router.push({ pathname: '/waypoint/[id]', params: { id: w.id } })}>
              <View style={[styles.icon, { backgroundColor: w.color || ic.color }]}><Icon name={ic.icon as any} size={18} color="#fff" /></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{w.name}</Text>
                <Text style={s.muted}>{ic.label} · {formatDistance(d, units)} {degToCardinal(bearingDeg(center, [w.lon, w.lat]))} · {new Date(w.created).toLocaleDateString()}</Text>
              </View>
              <Pressable hitSlop={10} onPress={() => { flyTo({ center: [w.lon, w.lat], zoom: 16 }); router.dismissTo('/'); }}>
                <Icon name="map-marker-radius-outline" size={24} color={C.brand} />
              </Pressable>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 16, fontWeight: '600', color: C.ink },
});
