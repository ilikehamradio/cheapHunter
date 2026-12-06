import { Marker } from '@maplibre/maplibre-react-native';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { featuresAtPoint, type FeatureRow } from '../lib/db';
import { formatCoord } from '../lib/geo';
import { useMapBus } from '../lib/mapBus';
import { ACCESS_LABELS, LAND_LABELS } from '../lib/publicLand';
import type { SearchPin } from '../lib/mapBus';
import { addWaypoint } from '../lib/markups';
import { useSettings } from '../lib/settings';
import { C, Icon } from './ui';

const PIN_COLOR = '#d32f2f';

/** The dropped pin on the map. */
export function SearchPinMarker({ pin, onPress }: { pin: SearchPin; onPress: () => void }) {
  return (
    <Marker id="search-pin" lngLat={pin.coord} anchor="bottom" onPress={onPress}>
      <View style={st.pinWrap} collapsable={false}>
        <Icon name="map-marker" size={46} color={PIN_COLOR} />
      </View>
    </Marker>
  );
}

/**
 * Land record under the pin. Re-checks whenever stored land data changes, because
 * a freshly searched area's parcels usually arrive a few seconds after the pin.
 * `undefined` = still checking, `null` = nothing stored here (yet).
 */
function useLandAtPin(pin: SearchPin) {
  const dataVersion = useMapBus((s) => s.dataVersion);
  const [land, setLand] = useState<FeatureRow | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    featuresAtPoint(pin.coord[0], pin.coord[1])
      .then((rows) => !cancelled && setLand(rows[0] ?? null))
      .catch(() => !cancelled && setLand(null));
    return () => {
      cancelled = true;
    };
  }, [pin, dataVersion]);
  return land;
}

/** Card under the pin: who owns the land there, plus contact / save / copy / clear. */
export function SearchPinCard({ pin, onClose, onLand }: { pin: SearchPin; onClose: () => void; onLand?: (key: string | null) => void }) {
  const coordFormat = useSettings((s) => s.coordFormat);
  const [copied, setCopied] = useState(false);
  const land = useLandAtPin(pin);
  useEffect(() => {
    onLand?.(land?.key ?? null);
  }, [land, onLand]);
  const coords = formatCoord(pin.coord[0], pin.coord[1], coordFormat);
  const label = pin.label === formatCoord(pin.coord[0], pin.coord[1], 'dd') ? 'Dropped pin' : pin.label;

  const save = async () => {
    // generic labels get the default "Pin <date>" name, which updates when you pick a type
    const id = await addWaypoint(pin.coord[0], pin.coord[1], 'pin', label === 'Dropped pin' || label === 'Your location' ? undefined : label);
    onClose();
    router.push({ pathname: '/waypoint/[id]', params: { id, isNew: '1' } });
  };

  return (
    <View style={st.card}>
      <Icon name="map-marker" size={26} color={PIN_COLOR} />
      <View style={{ flex: 1 }}>
        <Text style={st.title} numberOfLines={1}>{label}</Text>
        <Text style={st.sub} selectable>{coords}</Text>
        <LandSummary land={land} />
        <View style={st.actions}>
          {land ? (
            <>
              {land.kind === 'parcel' && land.owner ? (
                <Pressable style={st.act} onPress={() => router.push({ pathname: '/parcel/[key]', params: { key: land.key, focus: 'contact' } })}>
                  <Icon name="account-search-outline" size={18} color={C.brand} />
                  <Text style={st.actText}>Find contact</Text>
                </Pressable>
              ) : null}
              <Pressable style={st.act} onPress={() => router.push({ pathname: '/parcel/[key]', params: { key: land.key } })}>
                <Icon name="information-outline" size={18} color={C.brand} />
                <Text style={st.actText}>Details</Text>
              </Pressable>
            </>
          ) : null}
          <Pressable style={st.act} onPress={save}>
            <Icon name="map-marker-plus-outline" size={18} color={C.brand} />
            <Text style={st.actText}>Save waypoint</Text>
          </Pressable>
          <Pressable
            style={st.act}
            onPress={async () => {
              await Clipboard.setStringAsync(coords);
              setCopied(true);
            }}
          >
            <Icon name={copied ? 'check' : 'content-copy'} size={18} color={C.brand} />
            <Text style={st.actText}>{copied ? 'Copied' : 'Copy'}</Text>
          </Pressable>
        </View>
      </View>
      <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="Remove pin">
        <Icon name="close" size={22} color={C.sub} />
      </Pressable>
    </View>
  );
}

function LandSummary({ land }: { land: FeatureRow | null | undefined }) {
  if (land === undefined) return <Text style={st.land}>Looking up who owns this land…</Text>;
  if (land === null) {
    return (
      <Text style={st.landMuted}>
        No land record here yet. Property lines load in covered states when you have signal, or from a downloaded Offline area.
      </Text>
    );
  }
  if (land.kind === 'public') {
    return (
      <View style={st.landBox}>
        <Text style={st.landKicker}>{LAND_LABELS[land.cls ?? 'other'] ?? 'Public land'}{land.acres ? ` · ${land.acres.toFixed(0)} ac` : ''}</Text>
        <Text style={st.landOwner} numberOfLines={2}>{land.unit_name || land.owner}</Text>
        {land.access ? <Text style={st.landSub}>{ACCESS_LABELS[land.access] ?? land.access}</Text> : null}
      </View>
    );
  }
  return (
    <View style={st.landBox}>
      <Text style={st.landKicker}>Private land{land.acres ? ` · ${land.acres.toFixed(1)} ac` : ''}</Text>
      <Text style={st.landOwner} numberOfLines={2} selectable>{land.owner || 'Owner not listed'}</Text>
      {land.mail ? <Text style={st.landSub} numberOfLines={2} selectable>Mail: {land.mail}</Text> : null}
    </View>
  );
}

const st = StyleSheet.create({
  land: { fontSize: 13, color: C.sub, marginTop: 8, fontStyle: 'italic' },
  landMuted: { fontSize: 12, color: C.sub, marginTop: 8, lineHeight: 17 },
  landBox: { marginTop: 8, paddingLeft: 10, borderLeftWidth: 4, borderLeftColor: '#ff6f00' },
  landKicker: { fontSize: 11, color: C.sub, fontWeight: '700', textTransform: 'uppercase' },
  landOwner: { fontSize: 16, fontWeight: '700', color: C.ink, marginTop: 1 },
  landSub: { fontSize: 13, color: C.sub, marginTop: 2 },
  pinWrap: { alignItems: 'center', justifyContent: 'flex-end', height: 52 },
  card: { flexDirection: 'row', gap: 12, backgroundColor: '#fff', borderRadius: 14, padding: 14, marginHorizontal: 12, elevation: 8, shadowColor: '#000', shadowOpacity: 0.22, shadowRadius: 8, shadowOffset: { width: 0, height: 2 } },
  title: { fontSize: 17, fontWeight: '700', color: C.ink },
  sub: { fontSize: 13, color: C.sub, marginTop: 2, fontVariant: ['tabular-nums'] },
  actions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 18, rowGap: 10, marginTop: 10 },
  act: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  actText: { color: C.brand, fontWeight: '600', fontSize: 14 },
});
