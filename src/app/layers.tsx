import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { C, Chip, Row, Section, s } from '../components/ui';
import { BASEMAPS } from '../lib/basemaps';
import { LAND_COLORS, LAND_LABELS } from '../lib/publicLand';
import { useSettings } from '../lib/settings';

export default function Layers() {
  const st = useSettings();
  const toggle = (k: keyof typeof st, label: string, sub?: string) => (
    <Row label={label} sub={sub} right={<Switch value={!!st[k]} onValueChange={(v) => st.set({ [k]: v } as any)} trackColor={{ true: C.brand }} />} />
  );
  return (
    <ScrollView style={s.screen} contentContainerStyle={{ paddingBottom: 40 }}>
      <Section title="Basemap">
        <View style={styles.basemaps}>
          {BASEMAPS.map((b) => (
            <Pressable key={b.id} onPress={() => st.set({ basemap: b.id })} style={[styles.bm, st.basemap === b.id && styles.bmActive]}>
              <Text style={[styles.bmText, st.basemap === b.id && { color: '#fff' }]}>{b.name}</Text>
            </Pressable>
          ))}
        </View>
      </Section>
      <Section title="Land ownership">
        {toggle('showParcels', 'Private property lines', 'Parcel boundaries from county/state records')}
        {toggle('showOwnerLabels', 'Owner names & acreage labels')}
        {toggle('showPublicLand', 'Public land (PAD-US)', 'Federal, state, local & conservation land')}
        {toggle('showContacts', 'Color parcels by permission status', 'From your landowner contact log')}
        <View style={{ padding: 14 }}>
          <Text style={s.muted}>Private parcel shading</Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
            {[0, 0.1, 0.2, 0.35].map((o) => (
              <Chip key={o} label={o === 0 ? 'Lines only' : `${Math.round(o * 100)}%`} active={st.parcelOpacity === o} onPress={() => st.set({ parcelOpacity: o })} />
            ))}
          </View>
        </View>
      </Section>
      <Section title="Your data">
        {toggle('showWaypoints', 'Waypoints')}
        {toggle('showTracks', 'Tracks')}
        {toggle('showShapes', 'Saved areas & lines')}
      </Section>
      <Section title="Legend">
        {Object.entries(LAND_LABELS).map(([k, label]) => (
          <View key={k} style={styles.legendRow}>
            <View style={[styles.swatch, { backgroundColor: LAND_COLORS[k] }]} />
            <Text style={s.rowLabel}>{label}</Text>
          </View>
        ))}
        <Text style={[s.muted, { padding: 14 }]}>Dashed outline = public land closed to public access. Always confirm access and hunting regulations with the managing agency.</Text>
      </Section>
      <Section>
        <Row label="Manage data sources" icon="database-cog-outline" onPress={() => router.push('/sources')} />
      </Section>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  basemaps: { flexDirection: 'row', gap: 8, padding: 12 },
  bm: { flex: 1, paddingVertical: 18, borderRadius: 10, backgroundColor: '#ecebe4', alignItems: 'center' },
  bmActive: { backgroundColor: C.brand },
  bmText: { fontWeight: '700', color: C.ink },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 9 },
  swatch: { width: 22, height: 16, borderRadius: 3, borderWidth: 1, borderColor: 'rgba(0,0,0,0.2)' },
});
