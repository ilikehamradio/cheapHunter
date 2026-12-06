import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, C, Empty, Icon, s } from '../components/ui';
import { storageStats } from '../lib/db';
import { useMapBus } from '../lib/mapBus';
import { useDownloads, type Region } from '../lib/regions';
import { useSettings } from '../lib/settings';

export default function Downloads() {
  const { regions, live, refresh, remove, cancel, resume } = useDownloads();
  const enabledSources = useSettings((st) => st.enabledSources);
  const { setMode, flyTo } = useMapBus();
  const [stats, setStats] = useState({ n: 0, parcels: 0, pub: 0 });

  useFocusEffect(useCallback(() => {
    refresh();
    storageStats().then(setStats);
  }, [refresh]));

  const addArea = () => {
    setMode('selectArea');
    router.dismissTo('/');
  };

  const confirmDelete = (r: Region) =>
    Alert.alert('Delete offline area?', `"${r.name}" map tiles and land data will be removed (areas shared with other downloads are kept).`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => remove(r.id) },
    ]);

  return (
    <ScrollView style={s.screen} contentContainerStyle={{ paddingBottom: 40 }}>
      <View style={{ padding: 16, gap: 10 }}>
        <Text style={s.muted}>
          Downloaded areas work with no cell signal: map imagery, property lines, owner names and mailing addresses, and public land.
          {'\n'}Stored: {stats.parcels?.toLocaleString() ?? 0} parcels · {stats.pub?.toLocaleString() ?? 0} public land units
        </Text>
        <Button title="Download a new area" icon="map-marker-radius-outline" onPress={addArea} />
      </View>
      {regions.length === 0 ? (
        <Empty icon="cloud-download-outline" title="No offline areas yet" body="Pan the map to your hunting spot, tap “Download a new area”, then frame the area you want." />
      ) : null}
      {regions.map((r) => {
        const l = live[r.id];
        const pct = Math.round((l ? l.progress : r.progress) * 100);
        const active = !!l;
        return (
          <View key={r.id} style={styles.card}>
            <Pressable style={{ flex: 1 }} onPress={() => { flyTo({ bbox: r.bbox }); router.dismissTo('/'); }}>
              <Text style={styles.name}>{r.name}</Text>
              {active ? (
                <>
                  <Text style={s.muted}>{l.phase} · {pct}%</Text>
                  <Text style={s.muted}>{l.detail}</Text>
                  <View style={styles.bar}><View style={[styles.fill, { width: `${pct}%` }]} /></View>
                </>
              ) : (
                <Text style={[s.muted, r.status === 'error' && { color: C.danger }]}>
                  {r.status === 'complete'
                    ? `${r.featureCount.toLocaleString()} land records · ${r.tileCount.toLocaleString()} tiles · ${(r.bytes / 1048576).toFixed(0)} MB`
                    : r.status === 'error' ? `Failed: ${r.error}` : r.status === 'cancelled' ? 'Paused' : 'Waiting…'}
                </Text>
              )}
              <Text style={[s.muted, { fontSize: 11, marginTop: 2 }]}>
                {r.basemaps.join(', ')} · detail z{r.maxZoom} · {new Date(r.created).toLocaleDateString()}
              </Text>
            </Pressable>
            <View style={{ gap: 14, alignItems: 'center' }}>
              {active ? (
                <Pressable onPress={() => cancel(r.id)} hitSlop={8}><Icon name="pause-circle-outline" size={26} color={C.sub} /></Pressable>
              ) : r.status !== 'complete' ? (
                <Pressable onPress={() => resume(r.id, enabledSources)} hitSlop={8}><Icon name="play-circle-outline" size={26} color={C.brand} /></Pressable>
              ) : (
                <Pressable onPress={() => resume(r.id, enabledSources, true)} hitSlop={8}><Icon name="refresh" size={24} color={C.sub} /></Pressable>
              )}
              <Pressable onPress={() => confirmDelete(r)} hitSlop={8}><Icon name="trash-can-outline" size={24} color={C.danger} /></Pressable>
            </View>
          </View>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', gap: 12, backgroundColor: '#fff', marginHorizontal: 16, marginTop: 10, padding: 14, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  name: { fontSize: 16, fontWeight: '700', color: C.ink, marginBottom: 3 },
  bar: { height: 6, backgroundColor: '#e6e3da', borderRadius: 3, marginTop: 8, overflow: 'hidden' },
  fill: { height: 6, backgroundColor: C.brand },
});
