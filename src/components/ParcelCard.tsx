import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { getFeature, type FeatureRow } from '../lib/db';
import { ACCESS_LABELS, LAND_COLORS, LAND_LABELS } from '../lib/publicLand';
import { C, Icon } from './ui';

export function ParcelCard({ featureKey, onClose }: { featureKey: string; onClose: () => void }) {
  const [f, setF] = useState<FeatureRow | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    getFeature(featureKey).then(setF);
  }, [featureKey]);
  if (!f) return null;
  const isPublic = f.kind === 'public';
  const color = LAND_COLORS[f.cls ?? 'other'] ?? LAND_COLORS.other;
  return (
    <View style={st.card}>
      <View style={[st.swatch, { backgroundColor: color }]} />
      <View style={{ flex: 1 }}>
        <Text style={st.kicker}>{isPublic ? LAND_LABELS[f.cls ?? 'other'] : 'Private land'}{f.acres ? ` · ${f.acres.toFixed(1)} ac` : ''}</Text>
        <Text style={st.owner} numberOfLines={2}>{isPublic ? f.unit_name || f.owner : f.owner || 'Owner not listed'}</Text>
        {isPublic ? (
          <Text style={st.sub} numberOfLines={1}>{f.owner}{f.access ? ` · ${ACCESS_LABELS[f.access] ?? f.access}` : ''}</Text>
        ) : f.mail ? (
          <Text style={st.sub} numberOfLines={2}>Mail: {f.mail}</Text>
        ) : f.site ? (
          <Text style={st.sub} numberOfLines={1}>{f.site}</Text>
        ) : null}
        <View style={st.actions}>
          <Pressable style={st.act} onPress={() => router.push({ pathname: '/parcel/[key]', params: { key: f.key } })}>
            <Icon name="information-outline" size={18} color={C.brand} />
            <Text style={st.actText}>Details</Text>
          </Pressable>
          {!isPublic && f.owner ? (
            <Pressable style={st.act} onPress={() => router.push({ pathname: '/parcel/[key]', params: { key: f.key, focus: 'contact' } })}>
              <Icon name="account-search-outline" size={18} color={C.brand} />
              <Text style={st.actText}>Find contact</Text>
            </Pressable>
          ) : null}
          {!isPublic && f.mail ? (
            <Pressable
              style={st.act}
              onPress={async () => {
                await Clipboard.setStringAsync(`${f.owner ?? ''}\n${f.mail}`);
                setCopied(true);
              }}
            >
              <Icon name={copied ? 'check' : 'content-copy'} size={18} color={C.brand} />
              <Text style={st.actText}>{copied ? 'Copied' : 'Copy address'}</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
      <Pressable onPress={onClose} hitSlop={12}>
        <Icon name="close" size={22} color={C.sub} />
      </Pressable>
    </View>
  );
}

const st = StyleSheet.create({
  card: { flexDirection: 'row', gap: 12, backgroundColor: '#fff', borderRadius: 14, padding: 14, marginHorizontal: 12, elevation: 8, shadowColor: '#000', shadowOpacity: 0.22, shadowRadius: 8, shadowOffset: { width: 0, height: 2 } },
  swatch: { width: 6, borderRadius: 3 },
  kicker: { fontSize: 12, color: C.sub, fontWeight: '600', textTransform: 'uppercase' },
  owner: { fontSize: 17, fontWeight: '700', color: C.ink, marginTop: 2 },
  sub: { fontSize: 13, color: C.sub, marginTop: 3 },
  actions: { flexDirection: 'row', gap: 16, marginTop: 10 },
  act: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  actText: { color: C.brand, fontWeight: '600', fontSize: 14 },
});
