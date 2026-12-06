import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import type { FeatureRow } from '../lib/db';
import { buildLookups, parseMailing, parseOwner } from '../lib/ownerLookup';
import type { DataSource } from '../lib/sources';
import { C, Icon, Section, s } from './ui';

/** Link to the parcel's official online record, when its source provides one. */
export function recordLink(f: FeatureRow, src: DataSource | null): { label: string; url: string } | null {
  if (!src?.recordLinkField || !f.attrs) return null;
  const url = JSON.parse(f.attrs)[src.recordLinkField];
  return typeof url === 'string' && /^https:\/\//.test(url) ? { label: src.recordLinkLabel ?? 'Official parcel record', url } : null;
}

/**
 * "Find phone & email" for a private parcel: the parsed owner name(s) plus one-tap
 * searches on public people-search / business-registry / county sites.
 */
export function OwnerLookupSection({ f, src }: { f: FeatureRow; src: DataSource | null }) {
  const owner = parseOwner(f.owner, f.owner2, src?.ownerOrder);
  if (!owner.people.length && !owner.entity) return null;
  const place = parseMailing(f.mail);
  const record = recordLink(f, src);
  const groups = buildLookups({
    owner,
    place,
    propertyState: src && /^[A-Z]{2}$/.test(src.coverage) ? src.coverage : undefined,
    county: f.county,
    parcelNo: f.parcel_no,
    record,
  });

  return (
    <Section title="Find phone & email">
      <Text style={[s.muted, styles.intro]}>
        {owner.entity ? 'Owned by a business or trust — the state business registry lists its registered agent and officers.' : `Owner${owner.people.length > 1 ? 's' : ''}: ${owner.people.map((p) => p.full).join(' · ')}`}
        {place ? `\nMailing: ${[place.city, place.state].filter(Boolean).join(', ')} ${place.zip}` : ''}
      </Text>
      {groups.map((g) => (
        <View key={g.title}>
          <Text style={styles.groupTitle}>{g.title}</Text>
          {g.links.map((l) => (
            <Pressable key={l.url} style={({ pressed }) => [styles.link, pressed && { backgroundColor: '#f0eee8' }]} onPress={() => Linking.openURL(l.url)}>
              <Icon name={l.icon as any} size={20} color={C.brand} />
              <View style={{ flex: 1 }}>
                <Text style={styles.linkLabel}>{l.label}</Text>
                <Text style={s.muted} numberOfLines={1}>{l.sub}</Text>
              </View>
              <Icon name="open-in-new" size={16} color={C.sub} />
            </Pressable>
          ))}
        </View>
      ))}
      <Text style={[s.muted, styles.foot]}>
        Opens public lookup sites in your browser (needs signal). Phone numbers and emails aren’t in county records, so results vary — save what you find in the Permission tracker below and it stays on your phone offline.
      </Text>
    </Section>
  );
}

const styles = StyleSheet.create({
  intro: { paddingHorizontal: 14, paddingTop: 12, paddingBottom: 4, lineHeight: 19 },
  groupTitle: { fontSize: 12, fontWeight: '700', color: C.sub, textTransform: 'uppercase', paddingHorizontal: 14, paddingTop: 12, paddingBottom: 4 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  linkLabel: { fontSize: 15, color: C.ink, fontWeight: '600' },
  foot: { padding: 14, fontSize: 12 },
});
