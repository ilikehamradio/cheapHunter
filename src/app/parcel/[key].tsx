import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Linking, ScrollView, Share, StyleSheet, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { OwnerLookupSection, recordLink } from '../../components/OwnerLookup';
import { PermissionDocs } from '../../components/PermissionDocs';
import { Button, C, Chip, Row, Section, s } from '../../components/ui';
import { getFeature, parcelsByOwner, type FeatureRow } from '../../lib/db';
import { formatCoord } from '../../lib/geo';
import { allSources } from '../../lib/landData';
import { useMapBus } from '../../lib/mapBus';
import { CONTACT_STATUSES, getContact, saveContact } from '../../lib/markups';
import { ACCESS_LABELS, LAND_COLORS, LAND_LABELS } from '../../lib/publicLand';
import { useSettings } from '../../lib/settings';
import type { DataSource } from '../../lib/sources';

const money = (v: number | null) => (v ? `$${Math.round(v).toLocaleString()}` : null);

function permissionLetter(f: FeatureRow, from: string) {
  const date = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
  return `${date}

${f.owner ?? 'Landowner'}
${(f.mail ?? '').split(', ').join('\n')}

Dear ${f.owner ?? 'Landowner'},

My name is ${from || '[your name]'}, and I'm a local hunter. I'm writing to respectfully ask for permission to hunt on your property${f.site ? ` at ${f.site}` : ''}${f.parcel_no ? ` (parcel ${f.parcel_no})` : ''}${f.acres ? `, about ${f.acres.toFixed(0)} acres` : ''}.

I am a licensed, safety-certified hunter. I follow all game laws, respect property and livestock, close every gate I open, pack out everything I bring in, and will only park and access where you say. I'm happy to sign a liability release, provide references, and share any game or help with work around the property.

If you're open to it, I'd welcome the chance to meet and talk about any rules or limits you'd like. Even if the answer is no, thank you for your time.

Phone: [your phone]
Email: [your email]

Sincerely,
${from || '[your name]'}
`;
}

export default function ParcelDetail() {
  const { key, focus } = useLocalSearchParams<{ key: string; focus?: string }>();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const nav = useNavigation();
  const coordFormat = useSettings((st) => st.coordFormat);
  const flyTo = useMapBus((st) => st.flyTo);
  const [f, setF] = useState<FeatureRow | null>(null);
  const [src, setSrc] = useState<DataSource | null>(null);
  const [others, setOthers] = useState<FeatureRow[]>([]);
  const [status, setStatus] = useState('none');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [myName, setMyName] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    (async () => {
      const row = await getFeature(key);
      setF(row);
      if (!row) return;
      nav.setOptions({ title: row.kind === 'public' ? 'Public Land' : 'Private Property' });
      setSrc((await allSources()).find((x) => x.id === row.source_id) ?? null);
      if (row.kind === 'parcel' && row.owner) setOthers(await parcelsByOwner(row.owner, row.key));
      const c = await getContact(row.key);
      if (c) {
        setStatus(c.status);
        setPhone(c.phone ?? '');
        setEmail(c.email ?? '');
        setNotes(c.notes ?? '');
      }
    })();
  }, [key, nav]);

  if (!f) return <View style={s.screen} />;
  const isPublic = f.kind === 'public';
  const attrs: Record<string, any> = f.attrs ? JSON.parse(f.attrs) : {};
  const cx = (f.minx + f.maxx) / 2;
  const cy = (f.miny + f.maxy) / 2;

  const save = async () => {
    await saveContact({ feature_key: f.key, owner: f.owner, status, phone: phone || null, email: email || null, notes: notes || null });
    useMapBus.getState().bumpData();
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };

  const copy = async (text: string) => {
    await Clipboard.setStringAsync(text);
    Alert.alert('Copied', text);
  };

  return (
    <ScrollView ref={scrollRef} style={s.screen} contentContainerStyle={{ paddingBottom: 60 }}>
      <View style={[styles.header, { borderLeftColor: LAND_COLORS[f.cls ?? 'other'] ?? '#999' }]}>
        <Text style={styles.kicker}>{isPublic ? LAND_LABELS[f.cls ?? 'other'] : 'Private Land'}</Text>
        <Text style={styles.title} selectable>{isPublic ? f.unit_name || f.owner : f.owner || 'Owner not listed'}</Text>
        {f.owner2 && !isPublic ? <Text style={styles.sub} selectable>{f.owner2}</Text> : null}
        <Text style={styles.sub}>{[f.acres ? `${f.acres.toFixed(2)} acres` : null, f.county].filter(Boolean).join(' · ')}</Text>
      </View>

      {isPublic ? (
        <Section title="Public land">
          <Row label="Managed by" value={f.owner} />
          {f.owner2 && f.owner2 !== f.owner ? <Row label="Owned by" value={f.owner2} /> : null}
          <Row label="Public access" value={ACCESS_LABELS[f.access ?? ''] ?? f.access ?? 'Unknown'} />
          {f.legal ? <Row label="Designation" value={f.legal} /> : null}
          {attrs.Loc_Mang ? <Row label="Local manager" value={attrs.Loc_Mang} /> : null}
          <Text style={[s.muted, { padding: 14 }]}>PAD-US shows ownership, not hunting rules. Check the managing agency’s regulations, seasons and any closures before you hunt.</Text>
        </Section>
      ) : (
        <Section title="Owner contact (public record)">
          <Row label="Owner" value={f.owner} selectable />
          {f.mail ? <Row label="Mailing address" value={f.mail} selectable onPress={() => copy(`${f.owner ?? ''}\n${f.mail}`)} right={<Text style={styles.link}>Copy</Text>} /> : recordLink(f, src) ? (
            <Row
              label="Mailing address"
              sub={`Not in the map data — shown on the ${recordLink(f, src)!.label}`}
              icon="bank-outline"
              onPress={() => Linking.openURL(recordLink(f, src)!.url)}
              right={<Text style={styles.link}>Open</Text>}
            />
          ) : (
            <Row label="Mailing address" value="Not published by this county" />
          )}
          {f.site ? <Row label="Property address" value={f.site} selectable /> : null}
          <View style={{ flexDirection: 'row', gap: 8, padding: 12, flexWrap: 'wrap' }}>
            {f.mail ? <Button title="Open in Maps" kind="secondary" icon="map-search-outline" onPress={() => Linking.openURL(`https://maps.google.com/?q=${encodeURIComponent(f.mail!)}`)} /> : null}
            <Button title="Share" kind="secondary" icon="share-variant" onPress={() => Share.share({ message: `${f.owner}\n${f.mail ?? ''}\n${f.acres?.toFixed(1)} ac · ${f.county ?? ''}\nParcel ${f.parcel_no ?? ''}\n${formatCoord(cx, cy, 'dd')}` })} />
          </View>
          <Text style={[s.muted, { paddingHorizontal: 14, paddingBottom: 12 }]}>
            Assessor records include names and mailing addresses only; phone numbers aren’t part of public land records. A mailed letter is the most reliable first contact.
          </Text>
        </Section>
      )}

      {!isPublic ? (
        <View onLayout={(e) => focus === 'contact' && scrollRef.current?.scrollTo({ y: e.nativeEvent.layout.y - 8, animated: true })}>
          <OwnerLookupSection f={f} src={src} />
        </View>
      ) : null}

      {!isPublic ? (
        <Section title="Permission tracker">
          <View style={styles.chips}>
            {CONTACT_STATUSES.map((c) => <Chip key={c.id} label={c.label} active={status === c.id} color={c.color} onPress={() => setStatus(c.id)} />)}
          </View>
          <View style={{ padding: 12, gap: 8 }}>
            <TextInput style={s.input} placeholder="Phone (if you get it)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholderTextColor="#999" />
            <TextInput style={s.input} placeholder="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" placeholderTextColor="#999" />
            <TextInput style={[s.input, { minHeight: 80 }]} placeholder="Notes: who you talked to, rules, dates…" value={notes} onChangeText={setNotes} multiline placeholderTextColor="#999" />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button title={saved ? 'Saved' : 'Save'} icon={saved ? 'check' : 'content-save-outline'} onPress={save} style={{ flex: 1 }} />
              {phone ? <Button title="Call" kind="secondary" icon="phone" onPress={() => Linking.openURL(`tel:${phone}`)} /> : null}
            </View>
            <PermissionDocs featureKey={f.key} owner={f.owner} onChange={() => useMapBus.getState().bumpData()} />
          </View>
        </Section>
      ) : null}

      {!isPublic && f.mail ? (
        <Section title="Ask for permission">
          <View style={{ padding: 12, gap: 8 }}>
            <TextInput style={s.input} placeholder="Your name (for the letter)" value={myName} onChangeText={setMyName} placeholderTextColor="#999" />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button title="Share letter" icon="email-outline" onPress={() => Share.share({ message: permissionLetter(f, myName) })} style={{ flex: 1 }} />
              <Button title="Copy" kind="secondary" icon="content-copy" onPress={() => copy(permissionLetter(f, myName))} />
            </View>
            <Text style={s.muted}>Generates a polite, pre-addressed hunting permission request you can print and mail.</Text>
          </View>
        </Section>
      ) : null}

      <Section title="Parcel record">
        {f.parcel_no ? <Row label="Parcel ID" value={f.parcel_no} selectable /> : null}
        {f.value ? <Row label="Assessed / market value" value={money(f.value)} /> : null}
        {f.legal && !isPublic ? <Row label="Legal description" value={f.legal} selectable /> : null}
        <Row label="Center" value={formatCoord(cx, cy, coordFormat)} selectable onPress={() => copy(formatCoord(cx, cy, coordFormat))} right={<Text style={styles.link}>Copy</Text>} />
        {Object.entries(attrs)
          .filter(([, v]) => v !== null && v !== '' && v !== ' ')
          .slice(0, 60)
          .map(([k, v]) => <Row key={k} label={k} value={String(v)} selectable />)}
      </Section>

      {others.length ? (
        <Section title={`Other land owned by ${f.owner} (${others.length})`}>
          {others.map((o) => (
            <Row
              key={o.key}
              label={`${o.acres?.toFixed(1) ?? '?'} ac${o.county ? ` · ${o.county}` : ''}`}
              sub={o.site ?? undefined}
              onPress={() => {
                flyTo({ bbox: [o.minx, o.miny, o.maxx, o.maxy], selectKey: o.key });
                router.dismissTo('/');
              }}
            />
          ))}
        </Section>
      ) : null}

      <Section>
        <Row label="Show on map" icon="map-outline" onPress={() => { flyTo({ bbox: [f.minx, f.miny, f.maxx, f.maxy], selectKey: f.key }); router.dismissTo('/'); }} />
      </Section>
      <Text style={[s.muted, { margin: 16, fontSize: 11 }]}>
        Source: {src?.attribution ?? f.source_id}. Updated {new Date(f.updated).toLocaleDateString()}. Public records may be out of date; boundaries are approximate and not a legal survey.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  header: { backgroundColor: '#fff', padding: 16, borderLeftWidth: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  kicker: { fontSize: 12, fontWeight: '700', color: C.sub, textTransform: 'uppercase' },
  title: { fontSize: 22, fontWeight: '800', color: C.ink, marginTop: 4 },
  sub: { fontSize: 14, color: C.sub, marginTop: 3 },
  link: { color: C.brand, fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: 12, paddingBottom: 0 },
});
