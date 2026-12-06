import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { C, Chip, Empty, s } from '../components/ui';
import { CONTACT_STATUSES, listContacts } from '../lib/markups';

type Item = Awaited<ReturnType<typeof listContacts>>[number];

export default function Contacts() {
  const [items, setItems] = useState<Item[]>([]);
  const [filter, setFilter] = useState<string | null>(null);
  useFocusEffect(useCallback(() => { listContacts().then(setItems); }, []));
  const shown = filter ? items.filter((i) => i.status === filter) : items;

  return (
    <View style={s.screen}>
      <FlatList
        data={shown}
        keyExtractor={(i) => i.feature_key}
        ListHeaderComponent={
          <View style={styles.filters}>
            <Chip label={`All (${items.length})`} active={!filter} onPress={() => setFilter(null)} />
            {CONTACT_STATUSES.filter((c) => items.some((i) => i.status === c.id)).map((c) => (
              <Chip key={c.id} label={c.label} color={c.color} active={filter === c.id} onPress={() => setFilter(c.id)} />
            ))}
          </View>
        }
        ListEmptyComponent={<Empty icon="account-box-multiple-outline" title="No landowners tracked yet" body="Tap a private parcel, open Details, and set a permission status to start your outreach list." />}
        renderItem={({ item }) => {
          const st = CONTACT_STATUSES.find((c) => c.id === item.status) ?? CONTACT_STATUSES[0];
          return (
            <Pressable style={styles.row} onPress={() => router.push({ pathname: '/parcel/[key]', params: { key: item.feature_key } })}>
              <View style={[styles.dot, { backgroundColor: st.color }]} />
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{item.owner ?? 'Unknown owner'}</Text>
                <Text style={s.muted}>{st.label}{item.acres ? ` · ${item.acres.toFixed(0)} ac` : ''}{item.county ? ` · ${item.county}` : ''}</Text>
                {item.notes ? <Text style={s.muted} numberOfLines={1}>{item.notes}</Text> : null}
                {item.docs ? <Text style={[s.muted, { color: C.brand }]}>📎 {item.docs} permission document{item.docs > 1 ? 's' : ''}</Text> : null}
              </View>
              <Text style={s.muted}>{new Date(item.updated).toLocaleDateString()}</Text>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  dot: { width: 12, height: 12, borderRadius: 6 },
  name: { fontSize: 15, fontWeight: '600', color: C.ink },
});
