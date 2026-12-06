import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { Button, C, Row, Section, s } from '../components/ui';
import { deleteCustomSource, deleteSourceData, saveCustomSource, uid } from '../lib/db';
import { allSources, fetchLayerInfo } from '../lib/landData';
import { useMapBus } from '../lib/mapBus';
import { useSettings } from '../lib/settings';
import { guessFieldMap, type DataSource } from '../lib/sources';

/** Convert an ArcGIS layer extent to WGS84 (handles 4326 and Web Mercator). */
function extentToBbox(ext: any): DataSource['bbox'] | null {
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

export default function Sources() {
  const { enabledSources, set } = useSettings();
  const center = useMapBus((st) => st.center);
  const [sources, setSources] = useState<DataSource[]>([]);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { allSources().then(setSources); }, []);
  useFocusEffect(load);

  const add = async () => {
    let u = url.trim().replace(/\/query.*$/, '').replace(/\?.*$/, '').replace(/\/$/, '');
    if (!/\/(FeatureServer|MapServer)\/\d+$/.test(u)) {
      Alert.alert('Need a layer URL', 'Paste an ArcGIS REST layer URL ending in /FeatureServer/0 or /MapServer/<number>. Most county GIS sites list one under "REST services" or "API".');
      return;
    }
    setBusy(true);
    try {
      const info = await fetchLayerInfo(u);
      if (info.geometryType !== 'esriGeometryPolygon') throw new Error('That layer is not a polygon (parcel) layer.');
      const names: string[] = (info.fields ?? []).map((f: any) => f.name);
      const fields = guessFieldMap(names);
      if (!fields.owner.length) throw new Error(`Couldn't find an owner-name field. Fields: ${names.slice(0, 25).join(', ')}`);
      const bbox = extentToBbox(info.extent) ?? [center[0] - 1, center[1] - 1, center[0] + 1, center[1] + 1];
      const src: DataSource = {
        id: `custom-${uid()}`,
        name: info.name ?? 'Custom parcels',
        kind: 'parcel',
        url: u,
        coverage: 'Custom',
        bbox,
        fields,
        attribution: info.copyrightText || `County GIS: ${new URL(u).host}`,
        custom: true,
      };
      await saveCustomSource(src);
      setUrl('');
      load();
      Alert.alert('Source added', `${src.name}\nOwner field: ${fields.owner[0]}\nMailing: ${fields.mail?.join(', ') || 'not found'}\nAcres: ${fields.acres ?? 'calculated from shape'}`);
    } catch (e: any) {
      Alert.alert('Could not add source', e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = (src: DataSource) =>
    Alert.alert(src.custom ? 'Remove source?' : 'Delete downloaded data?', src.name, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: src.custom ? 'Remove' : 'Delete data',
        style: 'destructive',
        onPress: async () => {
          if (src.custom) await deleteCustomSource(src.id);
          else await deleteSourceData(src.id);
          useMapBus.getState().bumpData();
          load();
        },
      },
    ]);

  return (
    <ScrollView style={s.screen} contentContainerStyle={{ paddingBottom: 50 }} keyboardShouldPersistTaps="handled">
      <Text style={[s.muted, { padding: 16, paddingBottom: 0 }]}>
        Land ownership comes straight from public government GIS services — no subscription. Statewide parcel data with owner names is
        built in for the states below; for anywhere else, add your county’s public parcel layer.
      </Text>
      <Section title="Built-in sources">
        {sources.filter((x) => !x.custom).map((src) => (
          <Row
            key={src.id}
            label={`${src.coverage} · ${src.name}`}
            sub={src.kind === 'public' ? 'Public land nationwide' : src.fields.mail ? 'Owner name + mailing address' : 'Owner name'}
            right={<Switch value={enabledSources[src.id] !== false} onValueChange={(v) => set({ enabledSources: { ...enabledSources, [src.id]: v } })} trackColor={{ true: C.brand }} />}
            onPress={() => remove(src)}
          />
        ))}
      </Section>
      <Section title="Your county sources">
        {sources.filter((x) => x.custom).map((src) => (
          <Row
            key={src.id}
            label={src.name}
            sub={src.url}
            right={<Switch value={enabledSources[src.id] !== false} onValueChange={(v) => set({ enabledSources: { ...enabledSources, [src.id]: v } })} trackColor={{ true: C.brand }} />}
            onPress={() => remove(src)}
          />
        ))}
        <View style={{ padding: 12, gap: 8 }}>
          <TextInput
            style={s.input}
            placeholder="https://…/arcgis/rest/services/Parcels/FeatureServer/0"
            placeholderTextColor="#999"
            value={url}
            onChangeText={setUrl}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
          />
          <Button title="Add county parcel layer" icon="plus" onPress={add} loading={busy} disabled={!url.trim()} />
          <Text style={s.muted}>Tip: search “[your county] GIS parcels FeatureServer”. Many counties and states publish free public parcel layers with owner names.</Text>
        </View>
      </Section>
      <Text style={[s.muted, { margin: 16, fontSize: 11 }]}>Tap a source to delete its downloaded data. Turning a source off hides it from new downloads and browsing.</Text>
    </ScrollView>
  );
}
