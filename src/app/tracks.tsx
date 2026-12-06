import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { Button, C, Empty, Icon, s } from '../components/ui';
import { getDb } from '../lib/db';
import { formatDistance } from '../lib/geo';
import { useMapBus } from '../lib/mapBus';
import { useSettings } from '../lib/settings';
import { listTracks, trackCoords, useTracking, type TrackRow } from '../lib/tracking';

function duration(ms: number) {
  const m = Math.round(ms / 60000);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

export default function Tracks() {
  const [items, setItems] = useState<TrackRow[]>([]);
  const units = useSettings((st) => st.units);
  const flyTo = useMapBus((st) => st.flyTo);
  const tracking = useTracking();
  const [now, setNow] = useState(() => Date.now());
  const load = useCallback(() => {
    listTracks().then(setItems);
    setNow(Date.now());
  }, []);
  useFocusEffect(load);

  const setVisible = async (t: TrackRow, v: boolean) => {
    const db = await getDb();
    await db.runAsync('UPDATE tracks SET visible = ? WHERE id = ?', v ? 1 : 0, t.id);
    load();
  };

  const show = async (t: TrackRow) => {
    const pts = await trackCoords(t.id);
    if (!pts.length) return;
    const xs = pts.map((p) => p.lon);
    const ys = pts.map((p) => p.lat);
    flyTo({ bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
    router.dismissTo('/');
  };

  const remove = (t: TrackRow) =>
    Alert.alert('Delete track?', t.name, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        const db = await getDb();
        await db.runAsync('DELETE FROM track_points WHERE track_id = ?', t.id);
        await db.runAsync('DELETE FROM tracks WHERE id = ?', t.id);
        load();
      } },
    ]);

  const toggleRecord = async () => {
    try {
      if (tracking.activeId) await tracking.stop();
      else await tracking.start();
      load();
    } catch (e: any) {
      Alert.alert('Track recording', e?.message ?? String(e));
    }
  };

  return (
    <View style={s.screen}>
      <View style={{ padding: 16 }}>
        <Button
          title={tracking.activeId ? 'Stop recording' : 'Start recording'}
          icon={tracking.activeId ? 'stop-circle' : 'record-circle-outline'}
          kind={tracking.activeId ? 'danger' : 'primary'}
          onPress={toggleRecord}
        />
        <Text style={[s.muted, { marginTop: 8 }]}>Tracks record in the background with the screen off and need no signal.</Text>
      </View>
      <FlatList
        data={items}
        keyExtractor={(t) => t.id}
        ListEmptyComponent={<Empty icon="map-marker-path" title="No tracks yet" body="Record your walk in so you can find your way back to the truck — or to a blood trail." />}
        renderItem={({ item: t }) => (
          <Pressable style={styles.row} onPress={() => show(t)} onLongPress={() => remove(t)}>
            <View style={[styles.swatch, { backgroundColor: t.color }]} />
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{t.name}{tracking.activeId === t.id ? '  ● REC' : ''}</Text>
              <Text style={s.muted}>
                {formatDistance(t.distance, units)} · {duration((t.ended ?? now) - t.started)}
              </Text>
            </View>
            <Switch value={!!t.visible} onValueChange={(v) => setVisible(t, v)} trackColor={{ true: C.brand }} />
            <Pressable onPress={() => remove(t)} hitSlop={8}><Icon name="trash-can-outline" size={22} color={C.danger} /></Pressable>
          </Pressable>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  swatch: { width: 6, height: 36, borderRadius: 3 },
  name: { fontSize: 15, fontWeight: '600', color: C.ink },
});
