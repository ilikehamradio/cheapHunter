import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, C, Icon, Row, Section, s } from '../components/ui';
import { degToCardinal } from '../lib/geo';
import { useMapBus } from '../lib/mapBus';
import { useSettings } from '../lib/settings';
import { dayOutlook, fmtTime } from '../lib/solunar';
import { currentPeriod, getForecast, type Forecast } from '../lib/weather';

export default function Conditions() {
  const center = useMapBus((st) => st.center);
  const setScentCone = useMapBus((st) => st.setScentCone);
  const offset = useSettings((st) => st.shootingOffsetMin);
  const [fc, setFc] = useState<Forecast | null>(null);
  const [stale, setStale] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [lon, lat] = center;

  useEffect(() => {
    getForecast(lat, lon)
      .then((r) => { setFc(r?.forecast ?? null); setStale(!!r?.stale); })
      .catch((e) => setErr(String(e?.message ?? e)))
      .finally(() => setLoading(false));
  }, [lat, lon]);

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() + i);
    return dayOutlook(d, lat, lon, offset);
  }), [lat, lon, offset]);
  const today = days[0];
  const now = fc ? currentPeriod(fc) : undefined;

  // hourly wind for today's legal hours
  const huntHours = fc?.hourly.filter((h) => {
    const t = Date.parse(h.start);
    return t >= today.legalStart.getTime() - 3600e3 && t <= days[1].legalEnd.getTime();
  }).slice(0, 36) ?? [];

  return (
    <ScrollView style={s.screen} contentContainerStyle={{ paddingBottom: 50 }}>
      <View style={styles.hero}>
        <Text style={styles.place}>{fc?.place ?? `${lat.toFixed(3)}, ${lon.toFixed(3)}`}</Text>
        {loading ? <ActivityIndicator color="#fff" style={{ marginTop: 12 }} /> : now ? (
          <>
            <Text style={styles.temp}>{now.temp}°{now.tempUnit}</Text>
            <Text style={styles.heroSub}>{now.short}</Text>
            <View style={styles.windRow}>
              <View style={{ transform: [{ rotate: `${((now.windFromDeg ?? 0) + 180) % 360}deg` }] }}>
                <Icon name="navigation" size={30} color="#fff" />
              </View>
              <Text style={styles.wind}>Wind from {now.windDir} at {now.windMph} mph</Text>
            </View>
            <Text style={styles.heroSub}>Your scent drifts toward the {degToCardinal(((now.windFromDeg ?? 0) + 180) % 360)}</Text>
          </>
        ) : (
          <Text style={styles.heroSub}>{err ? 'Weather unavailable offline — sun & moon times below still work.' : 'No forecast'}</Text>
        )}
        {stale && fc ? <Text style={styles.stale}>Offline · forecast saved {new Date(fc.fetched).toLocaleString()}</Text> : null}
      </View>

      {now ? (
        <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
          <Button title="Show scent cone on map" icon="weather-windy" onPress={() => { setScentCone({ origin: 'user' }); router.dismissTo('/'); }} />
        </View>
      ) : null}

      <Section title="Today's hunting times">
        <Row icon="weather-sunset-up" label="Legal light starts" value={fmtTime(today.legalStart)} />
        <Row icon="white-balance-sunny" label="Sunrise" value={fmtTime(today.sunrise)} />
        <Row icon="weather-sunset-down" label="Sunset" value={fmtTime(today.sunset)} />
        <Row icon="weather-night" label="Legal light ends" value={fmtTime(today.legalEnd)} />
        <Text style={[s.muted, { padding: 14 }]}>Legal light uses {offset} min before sunrise / after sunset. Check your state’s regulations — some differ.</Text>
      </Section>

      <Section title="Moon & solunar">
        <Row icon="moon-waning-crescent" label={today.moonPhaseName} value={`${Math.round(today.moonIllum * 100)}% lit`} />
        <Row label="Moonrise / moonset" value={`${fmtTime(today.moonrise)} / ${fmtTime(today.moonset)}`} />
        {today.majors.map((p, i) => <Row key={`M${i}`} label={`Major · ${p.label}`} value={`${fmtTime(p.start)} – ${fmtTime(p.end)}`} />)}
        {today.minors.map((p, i) => <Row key={`m${i}`} label={`Minor · ${p.label}`} value={`${fmtTime(p.start)} – ${fmtTime(p.end)}`} />)}
      </Section>

      {huntHours.length ? (
        <Section title="Hourly wind">
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ padding: 10, gap: 6 }}>
            {huntHours.map((h) => (
              <View key={h.start} style={styles.hour}>
                <Text style={styles.hourT}>{new Date(h.start).toLocaleTimeString([], { hour: 'numeric' })}</Text>
                <View style={{ transform: [{ rotate: `${((h.windFromDeg ?? 0) + 180) % 360}deg` }] }}>
                  <Icon name="navigation" size={20} color={C.brand} />
                </View>
                <Text style={styles.hourV}>{h.windDir}</Text>
                <Text style={styles.hourV}>{h.windMph} mph</Text>
                <Text style={styles.hourS}>{h.temp}°</Text>
                {h.precipPct ? <Text style={styles.hourS}>{h.precipPct}%</Text> : null}
              </View>
            ))}
          </ScrollView>
        </Section>
      ) : null}

      <Section title="7-day hunt forecast">
        {days.map((d, i) => {
          const daily = fc?.daily.find((x) => x.name && new Date(d.date).toLocaleDateString(undefined, { weekday: 'long' }) === x.name.replace(/ Night$/, ''));
          return (
            <View key={i} style={styles.day}>
              <View style={{ flex: 1 }}>
                <Text style={styles.dayName}>{i === 0 ? 'Today' : d.date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</Text>
                <Text style={s.muted}>Majors {d.majors.map((p) => fmtTime(p.start)).join(', ')} · {d.moonPhaseName}</Text>
                {daily ? <Text style={s.muted}>{daily.temp}° · {daily.short} · {daily.wind}</Text> : null}
              </View>
              <Text style={styles.stars}>{'★'.repeat(d.rating)}{'☆'.repeat(5 - d.rating)}</Text>
            </View>
          );
        })}
      </Section>
      <Text style={[s.muted, { margin: 16, fontSize: 11 }]}>Forecast: National Weather Service (weather.gov). Sun, moon and solunar times are calculated on your phone and work offline.</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  hero: { backgroundColor: C.brand, padding: 20, alignItems: 'center' },
  place: { color: '#d7e6d9', fontSize: 14, fontWeight: '600' },
  temp: { color: '#fff', fontSize: 52, fontWeight: '200' },
  heroSub: { color: '#e8f1ea', fontSize: 14, marginTop: 4, textAlign: 'center' },
  windRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 },
  wind: { color: '#fff', fontSize: 18, fontWeight: '700' },
  stale: { color: '#ffd54f', fontSize: 12, marginTop: 8 },
  hour: { width: 62, alignItems: 'center', gap: 3, paddingVertical: 8, borderRadius: 10, backgroundColor: '#f4f3ef' },
  hourT: { fontSize: 12, fontWeight: '700', color: C.ink },
  hourV: { fontSize: 12, color: C.ink },
  hourS: { fontSize: 11, color: C.sub },
  day: { flexDirection: 'row', alignItems: 'center', padding: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  dayName: { fontSize: 15, fontWeight: '600', color: C.ink },
  stars: { color: '#f9a825', fontSize: 15 },
});
