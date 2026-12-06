import { useState } from 'react';
import { Alert, StyleSheet, Text, TextInput, View } from 'react-native';
import { BASEMAPS, estimateTiles, type BasemapId } from '../lib/basemaps';
import { bboxArea } from '../lib/geo';
import { useMapBus } from '../lib/mapBus';
import { useDownloads } from '../lib/regions';
import { useSettings } from '../lib/settings';
import { Button, C, Chip, s } from './ui';

const ZOOMS = [
  { z: 14, label: 'Standard' },
  { z: 15, label: 'Detailed' },
  { z: 16, label: 'Max detail' },
];

export function AreaSelectPanel({ onDone }: { onDone: () => void }) {
  const bounds = useMapBus((st) => st.bounds);
  const zoom = useMapBus((st) => st.zoom);
  const { enabledSources, basemap } = useSettings();
  const start = useDownloads((st) => st.start);
  const [name, setName] = useState('');
  const [maxZoom, setMaxZoom] = useState(15);
  const [maps, setMaps] = useState<BasemapId[]>([basemap]);

  if (!bounds) return null;
  const est = estimateTiles(bounds, maxZoom, maps);
  const km2 = bboxArea(bounds);
  const tooBig = est.tiles > 120000;
  const toggle = (id: BasemapId) => setMaps((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]));

  const go = async () => {
    if (zoom < 8) {
      Alert.alert('Zoom in more', 'Pick a smaller area — roughly a county or less works best.');
      return;
    }
    await start({ name: name.trim() || `Area ${new Date().toLocaleDateString()}`, bbox: bounds, maxZoom, basemaps: maps, enabledSources });
    onDone();
  };

  return (
    <View style={st.panel}>
      <Text style={st.title}>Download this area for offline</Text>
      <Text style={s.muted}>Everything inside the frame: property lines, owner names &amp; mailing addresses, public land, and map imagery.</Text>
      <TextInput style={[s.input, { marginTop: 10 }]} placeholder="Name (e.g. Deer Camp)" value={name} onChangeText={setName} placeholderTextColor="#999" />
      <Text style={st.label}>Map detail</Text>
      <View style={st.chips}>
        {ZOOMS.map((zz) => <Chip key={zz.z} label={zz.label} active={maxZoom === zz.z} onPress={() => setMaxZoom(zz.z)} />)}
      </View>
      <Text style={st.label}>Basemaps</Text>
      <View style={st.chips}>
        {BASEMAPS.map((b) => <Chip key={b.id} label={b.name} active={maps.includes(b.id)} onPress={() => toggle(b.id)} />)}
      </View>
      <Text style={[s.muted, { marginTop: 10 }]}>
        ~{km2 < 10 ? km2.toFixed(1) : Math.round(km2).toLocaleString()} km² · {est.tiles.toLocaleString()} tiles · ~{est.mb < 10 ? est.mb.toFixed(1) : Math.round(est.mb)} MB + land data
      </Text>
      {tooBig ? <Text style={{ color: C.danger, marginTop: 4 }}>Too large — zoom in or lower the detail.</Text> : null}
      <View style={st.actions}>
        <Button title="Cancel" kind="secondary" onPress={onDone} style={{ flex: 1 }} />
        <Button title="Download" icon="download" onPress={go} disabled={tooBig || maps.length === 0} style={{ flex: 1.4 }} />
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  panel: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: C.bg, borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 16, paddingBottom: 28, elevation: 12, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 10 },
  title: { fontSize: 18, fontWeight: '700', color: C.ink, marginBottom: 4 },
  label: { fontSize: 12, fontWeight: '700', color: C.sub, textTransform: 'uppercase', marginTop: 12, marginBottom: 6 },
  chips: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
});
