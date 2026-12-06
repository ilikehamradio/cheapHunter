import { Image } from 'expo-image';
import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { openInMapApp } from '../../components/Navigation';
import { Button, C, Chip, Icon, Row, Section, s } from '../../components/ui';
import { TRAVEL_MODES, type TravelMode } from '../../lib/navigation';
import { bearingDeg, degToCardinal, distanceM, formatCoord, formatDistance, formatYards } from '../../lib/geo';
import { useMapBus } from '../../lib/mapBus';
import { deleteWaypoint, getWaypoint, updateWaypoint, WAYPOINT_ICONS, type Waypoint } from '../../lib/markups';
import { useSettings } from '../../lib/settings';
import * as Location from 'expo-location';

export default function WaypointEdit() {
  const { id, isNew } = useLocalSearchParams<{ id: string; isNew?: string }>();
  const { coordFormat, units } = useSettings();
  const { flyTo, setScentCone, setNavTarget } = useMapBus();
  const [travel, setTravel] = useState<TravelMode>('walk');
  const [w, setW] = useState<Waypoint | null>(null);
  const [here, setHere] = useState<[number, number] | null>(null);

  useEffect(() => {
    getWaypoint(id).then(setW);
    Location.getLastKnownPositionAsync().then((p) => p && setHere([p.coords.longitude, p.coords.latitude])).catch(() => {});
  }, [id]);

  if (!w) return <View style={s.screen} />;

  const set = (patch: Partial<Waypoint>) => setW({ ...w, ...patch });
  const save = async () => {
    await updateWaypoint(w);
    router.back();
  };

  const addPhoto = async (camera: boolean) => {
    const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return;
    const res = camera
      ? await ImagePicker.launchCameraAsync({ quality: 0.6 })
      : await ImagePicker.launchImageLibraryAsync({ quality: 0.6, mediaTypes: ['images'] });
    if (res.canceled || !res.assets[0]) return;
    const dir = new Directory(Paths.document, 'photos');
    dir.create({ intermediates: true, idempotent: true });
    const dest = new File(dir, `${w.id}-${Date.now()}.jpg`);
    new File(res.assets[0].uri).copySync(dest);
    set({ photo: dest.uri });
  };

  const remove = () =>
    Alert.alert('Delete waypoint?', w.name, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => { await deleteWaypoint(w.id); router.back(); } },
    ]);

  const dist = here ? distanceM(here, [w.lon, w.lat]) : null;

  return (
    <ScrollView style={s.screen} contentContainerStyle={{ paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
      <View style={{ padding: 16, gap: 8 }}>
        <TextInput style={[s.input, { fontSize: 18, fontWeight: '600' }]} value={w.name} onChangeText={(name) => set({ name })} selectTextOnFocus={isNew === '1'} />
      </View>
      <Section title="Navigate here">
        <View style={styles.modes}>
          {(Object.keys(TRAVEL_MODES) as TravelMode[]).map((m) => (
            <Chip key={m} label={TRAVEL_MODES[m].label} active={travel === m} onPress={() => setTravel(m)} />
          ))}
        </View>
        <View style={{ paddingHorizontal: 12, paddingBottom: 12, gap: 6 }}>
          <Button
            title={travel === 'truck' ? 'Drive there' : 'Start navigation'}
            icon={TRAVEL_MODES[travel].icon as any}
            onPress={() => {
              const target = { id: w.id, name: w.name, coord: [w.lon, w.lat] as [number, number], mode: travel };
              setNavTarget(target);
              if (travel === 'truck') openInMapApp(target);
              router.dismissTo('/');
            }}
          />
          <Text style={s.muted}>
            {travel === 'truck'
              ? 'Opens your default map app (Waze, Organic Maps, Google Maps…) for road directions; the line and distance stay on the Cheap Hunter map.'
              : 'Straight-line guidance with live distance and direction. Works with no signal.'}
          </Text>
        </View>
      </Section>
      <Section title="Type">
        <View style={styles.grid}>
          {WAYPOINT_ICONS.map((ic) => {
            const on = w.icon === ic.id;
            return (
              <Pressable
                key={ic.id}
                style={[styles.cell, on && { backgroundColor: ic.color }]}
                onPress={() => set({ icon: ic.id, color: ic.color, name: isNew === '1' && /^\w[\w /]* \d/.test(w.name) ? `${ic.label} ${new Date().toLocaleDateString()}` : w.name })}
              >
                <Icon name={ic.icon as any} size={22} color={on ? '#fff' : ic.color} />
                <Text style={[styles.cellText, on && { color: '#fff' }]} numberOfLines={1}>{ic.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </Section>
      <Section title="Notes">
        <TextInput
          style={[s.input, { borderWidth: 0, minHeight: 90, textAlignVertical: 'top' }]}
          multiline
          placeholder="Wind it works on, entry route, sightings, camera card dates…"
          placeholderTextColor="#999"
          value={w.notes ?? ''}
          onChangeText={(notes) => set({ notes })}
        />
      </Section>
      <Section title="Photo">
        {w.photo ? <Image source={{ uri: w.photo }} style={{ width: '100%', aspectRatio: 4 / 3 }} contentFit="cover" /> : null}
        <View style={{ flexDirection: 'row', gap: 8, padding: 12 }}>
          <Button title="Camera" kind="secondary" icon="camera-outline" onPress={() => addPhoto(true)} style={{ flex: 1 }} />
          <Button title="Library" kind="secondary" icon="image-outline" onPress={() => addPhoto(false)} style={{ flex: 1 }} />
        </View>
      </Section>
      <Section title="Location">
        <Row label="Coordinates" value={formatCoord(w.lon, w.lat, coordFormat)} selectable />
        {dist !== null ? (
          <Row label="From you" value={`${formatDistance(dist, units)} (${formatYards(dist)}) ${degToCardinal(bearingDeg(here!, [w.lon, w.lat]))} · ${bearingDeg(here!, [w.lon, w.lat]).toFixed(0)}°`} />
        ) : null}
        <Row label="Show on map" icon="map-outline" onPress={() => { flyTo({ center: [w.lon, w.lat], zoom: 17 }); router.dismissTo('/'); }} />
        <Row label="Show scent cone from here" icon="weather-windy" onPress={() => { setScentCone({ origin: [w.lon, w.lat] }); flyTo({ center: [w.lon, w.lat], zoom: 16 }); router.dismissTo('/'); }} />
      </Section>
      <View style={{ flexDirection: 'row', gap: 10, padding: 16 }}>
        <Button title="Delete" kind="danger" icon="trash-can-outline" onPress={remove} />
        <Button title="Save" icon="check" onPress={save} style={{ flex: 1 }} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  modes: { flexDirection: 'row', gap: 8, padding: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', padding: 6 },
  cell: { width: '25%', alignItems: 'center', paddingVertical: 10, borderRadius: 10, gap: 4 },
  cellText: { fontSize: 10, color: C.ink, textAlign: 'center', paddingHorizontal: 2 },
});
