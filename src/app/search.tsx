import * as Location from 'expo-location';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button, C, Icon, s } from '../components/ui';
import { searchOwners, type FeatureRow } from '../lib/db';
import { parseCoordinates, formatCoord } from '../lib/geo';
import { allSources, normalize, queryOwnerOnline, storeSingleFeature, type NormalizedFeature } from '../lib/landData';
import { useMapBus } from '../lib/mapBus';
import { listWaypoints, type Waypoint } from '../lib/markups';
import { LAND_LABELS } from '../lib/publicLand';
import { useSettings } from '../lib/settings';
import { bboxIntersects, type Bbox } from '../lib/sources';

export default function Search() {
  const [q, setQ] = useState('');
  const [local, setLocal] = useState<FeatureRow[]>([]);
  const [wps, setWps] = useState<Waypoint[]>([]);
  const [places, setPlaces] = useState<{ label: string; lon: number; lat: number }[]>([]);
  const [online, setOnline] = useState<NormalizedFeature[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { flyTo, center, setSearchPin } = useMapBus();
  const enabled = useSettings((st) => st.enabledSources);
  const allWps = useRef<Waypoint[]>([]);

  useEffect(() => { listWaypoints().then((w) => (allWps.current = w)); }, []);

  const onChange = (text: string) => {
    setQ(text);
    setOnline(null);
    setPlaces([]);
    setErr(null);
    if (text.trim().length < 2) {
      setLocal([]);
      setWps([]);
    }
  };

  useEffect(() => {
    const t = q.trim();
    if (t.length < 2) return;
    const h = setTimeout(async () => {
      setLocal(await searchOwners(t));
      const lower = t.toLowerCase();
      setWps(allWps.current.filter((w) => w.name.toLowerCase().includes(lower) || (w.notes ?? '').toLowerCase().includes(lower)).slice(0, 20));
    }, 250);
    return () => clearTimeout(h);
  }, [q]);

  const coords = parseCoordinates(q);
  /** Fly to a result and drop a pin on it (`label` = what the pin says). Waypoints already have their own marker. */
  const go = (bbox?: Bbox, c?: [number, number], key?: string, label?: string) => {
    const at: [number, number] | undefined = c ?? (bbox ? [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2] : undefined);
    setSearchPin(at && label ? { coord: at, label } : null);
    flyTo({ bbox, center: c, zoom: 16, selectKey: key });
    router.dismissTo('/');
  };

  const searchOnline = async () => {
    setBusy(true);
    setErr(null);
    try {
      const here: Bbox = [center[0] - 0.01, center[1] - 0.01, center[0] + 0.01, center[1] + 0.01];
      const srcs = (await allSources()).filter((x) => x.kind === 'parcel' && enabled[x.id] !== false && bboxIntersects(x.bbox, here));
      if (!srcs.length) throw new Error('No parcel source covers the area the map is centered on. Add one in Data Sources.');
      const results: NormalizedFeature[] = [];
      const failed: string[] = [];
      for (const src of srcs) {
        if (src.protocol === 'identify') {
          failed.push(`${src.coverage}: this state's service only supports searching downloaded areas`);
          continue;
        }
        try {
          const feats = await queryOwnerOnline(src, q.trim());
          for (const f of feats) {
            const n = normalize(src, f);
            if (n) results.push({ ...n, attrs: { ...n.attrs, __source: src.id } });
          }
        } catch (e: any) {
          failed.push(`${src.coverage}: ${e?.message ?? e}`);
        }
      }
      setOnline(results);
      if (failed.length) setErr(failed.join('\n'));
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  /** Save an online result so it can be opened (and kept offline). */
  const openOnline = async (n: NormalizedFeature) => {
    const b = await storeSingleFeature(n, n.attrs.__source);
    useMapBus.getState().bumpData();
    go(b, undefined, n.key, n.owner || 'Search result');
  };

  const geocode = async () => {
    setBusy(true);
    try {
      const r = await Location.geocodeAsync(q.trim());
      setPlaces(r.slice(0, 5).map((p) => ({ label: `${p.latitude.toFixed(4)}, ${p.longitude.toFixed(4)}`, lat: p.latitude, lon: p.longitude })));
      if (!r.length) setErr('No places found.');
    } catch {
      setErr('Place search needs a connection.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={s.screen}>
      <View style={styles.bar}>
        <Icon name="magnify" size={20} color={C.sub} />
        <TextInput
          autoFocus
          style={styles.input}
          placeholder="Owner name, parcel ID, waypoint, town or lat, lon"
          placeholderTextColor="#999"
          value={q}
          onChangeText={onChange}
          returnKeyType="search"
          autoCorrect={false}
        />
        {q ? <Pressable onPress={() => onChange('')}><Icon name="close-circle" size={18} color={C.sub} /></Pressable> : null}
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 40 }}>
        {coords ? (
          <Result icon="crosshairs-gps" title="Go to coordinates" sub={formatCoord(coords[0], coords[1], 'dd')} onPress={() => go(undefined, coords, undefined, formatCoord(coords[0], coords[1], 'dd'))} />
        ) : null}

        {local.length ? <Text style={styles.head}>Downloaded land records</Text> : null}
        {local.map((f) => (
          <Result
            key={f.key}
            icon={f.kind === 'public' ? 'pine-tree' : 'home-city-outline'}
            title={f.kind === 'public' ? f.unit_name || f.owner || '' : f.owner || 'Unknown'}
            sub={f.kind === 'public' ? `${LAND_LABELS[(f as any).cls] ?? 'Public land'}` : `${f.acres?.toFixed(1) ?? '?'} ac · ${f.county ?? ''}${f.mail ? ` · ${f.mail}` : ''}`}
            onPress={() => go([f.minx, f.miny, f.maxx, f.maxy], undefined, f.key, (f.kind === 'public' ? f.unit_name || f.owner : f.owner) || 'Search result')}
          />
        ))}

        {wps.length ? <Text style={styles.head}>Waypoints</Text> : null}
        {wps.map((w) => <Result key={w.id} icon="map-marker" title={w.name} sub={w.notes ?? ''} onPress={() => go(undefined, [w.lon, w.lat])} />)}

        {places.length ? <Text style={styles.head}>Places</Text> : null}
        {places.map((p, i) => <Result key={i} icon="city-variant-outline" title={q} sub={p.label} onPress={() => go(undefined, [p.lon, p.lat], undefined, q.trim())} />)}

        {online ? <Text style={styles.head}>Online county records ({online.length})</Text> : null}
        {online?.map((n) => (
          <Result key={n.key} icon="cloud-search-outline" title={n.owner || 'Unknown'} sub={`${n.acres?.toFixed(1) ?? '?'} ac · ${n.county} ${n.mail ? `· ${n.mail}` : ''}`} onPress={() => openOnline(n)} />
        ))}

        {q.trim().length >= 3 && !coords ? (
          <View style={{ padding: 16, gap: 10 }}>
            {busy ? <ActivityIndicator /> : null}
            {err ? <Text style={{ color: C.danger }}>{err}</Text> : null}
            <Button title="Search owner name online (this state)" kind="secondary" icon="cloud-search-outline" onPress={searchOnline} disabled={busy} />
            <Button title="Search places" kind="secondary" icon="city-variant-outline" onPress={geocode} disabled={busy} />
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

function Result({ icon, title, sub, onPress }: { icon: any; title: string; sub?: string; onPress: () => void }) {
  return (
    <Pressable style={styles.row} onPress={onPress}>
      <Icon name={icon} size={22} color={C.brand} />
      <View style={{ flex: 1 }}>
        <Text style={styles.title} numberOfLines={1}>{title}</Text>
        {sub ? <Text style={s.muted} numberOfLines={2}>{sub}</Text> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, margin: 12, paddingHorizontal: 12, backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: C.line },
  input: { flex: 1, paddingVertical: 12, fontSize: 16, color: C.ink },
  head: { fontSize: 12, fontWeight: '700', color: C.sub, textTransform: 'uppercase', paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  title: { fontSize: 15, fontWeight: '600', color: C.ink },
});
