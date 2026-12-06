import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, Switch, Text, View } from 'react-native';
import { C, Chip, Row, Section, s } from '../components/ui';
import { deleteAllTiles } from '../lib/basemaps';
import { storageStats } from '../lib/db';
import { clearBrowseCache } from '../lib/landData';
import { useMapBus } from '../lib/mapBus';
import { exportGpx } from '../lib/markups';
import { useDownloads } from '../lib/regions';
import { useSettings } from '../lib/settings';

export default function More() {
  const st = useSettings();
  const regions = useDownloads((d) => d.regions);
  const [stats, setStats] = useState({ n: 0, parcels: 0, pub: 0 });
  useEffect(() => { storageStats().then(setStats); }, []);

  return (
    <ScrollView style={s.screen} contentContainerStyle={{ paddingBottom: 50 }}>
      <Section title="Hunt tools">
        <Row icon="account-box-multiple-outline" label="Landowner contacts" sub="Permission requests & status" onPress={() => router.push('/contacts')} />
        <Row icon="map-marker-multiple-outline" label="Waypoints" onPress={() => router.push('/waypoints')} />
        <Row icon="map-marker-path" label="Tracks" onPress={() => router.push('/tracks')} />
        <Row icon="weather-partly-cloudy" label="Hunt conditions" sub="Wind, sun, moon & solunar" onPress={() => router.push('/conditions')} />
        <Row icon="download-circle-outline" label="Offline areas" onPress={() => router.push('/downloads')} />
        <Row icon="file-export-outline" label="Export waypoints, tracks & areas (GPX)" onPress={() => exportGpx().catch((e) => Alert.alert('Export failed', String(e?.message ?? e)))} />
      </Section>

      <Section title="Units & display">
        <View style={{ padding: 14, gap: 10 }}>
          <Text style={s.muted}>Units</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Chip label="Imperial (ft, mi, ac)" active={st.units === 'imperial'} onPress={() => st.set({ units: 'imperial' })} />
            <Chip label="Metric" active={st.units === 'metric'} onPress={() => st.set({ units: 'metric' })} />
          </View>
          <Text style={s.muted}>Coordinates</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Chip label="Decimal" active={st.coordFormat === 'dd'} onPress={() => st.set({ coordFormat: 'dd' })} />
            <Chip label="Deg Min Sec" active={st.coordFormat === 'dms'} onPress={() => st.set({ coordFormat: 'dms' })} />
            <Chip label="MGRS" active={st.coordFormat === 'mgrs'} onPress={() => st.set({ coordFormat: 'mgrs' })} />
          </View>
          <Text style={s.muted}>Legal shooting light (minutes before sunrise / after sunset)</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {[0, 15, 30, 45].map((m) => <Chip key={m} label={`${m}`} active={st.shootingOffsetMin === m} onPress={() => st.set({ shootingOffsetMin: m })} />)}
          </View>
          <Text style={s.muted}>Scent cone length</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {[200, 400, 800].map((m) => <Chip key={m} label={st.units === 'metric' ? `${m} m` : `${Math.round(m * 1.094)} yd`} active={st.scentConeLengthM === m} onPress={() => st.set({ scentConeLengthM: m })} />)}
          </View>
        </View>
      </Section>

      <Section title="Data">
        <Row icon="database-cog-outline" label="Data sources" sub="States, public land, add your county" onPress={() => router.push('/sources')} />
        <Row
          label="Save land data while browsing"
          sub="Areas you view online stay available offline"
          right={<Switch value={st.autoCache} onValueChange={(v) => st.set({ autoCache: v })} trackColor={{ true: C.brand }} />}
        />
        <Row label="Stored land records" value={`${(stats.parcels ?? 0).toLocaleString()} parcels · ${(stats.pub ?? 0).toLocaleString()} public`} />
        <Row
          icon="broom"
          label="Clear browsing cache"
          sub="Keeps your downloaded offline areas"
          onPress={async () => {
            await clearBrowseCache(regions.map((r) => r.bbox));
            useMapBus.getState().bumpData();
            setStats(await storageStats());
          }}
        />
        <Row
          icon="trash-can-outline"
          label="Delete all offline map tiles"
          onPress={() => Alert.alert('Delete all map tiles?', 'Land data, waypoints and tracks are kept. Re-run your offline areas to restore imagery.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Delete', style: 'destructive', onPress: () => deleteAllTiles() },
          ])}
        />
      </Section>

      <Section title="Legal">
        <Row icon="scale-balance" label="Disclaimer & terms" sub="Provided as-is · no warranty · not a survey" onPress={() => router.push('/disclaimer')} />
      </Section>

      <Text style={[s.muted, { margin: 16, lineHeight: 19 }]}>
        Cheap Hunter uses free public data: USGS National Map basemaps, USGS PAD-US public lands, state and county parcel records, and
        National Weather Service forecasts. Property lines are approximate and owner records can be out of date — always get permission
        and know your state’s trespass and hunting laws.
      </Text>
    </ScrollView>
  );
}
