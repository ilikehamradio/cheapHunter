import { Camera, Map, type CameraRef, type MapRef } from '@maplibre/maplibre-react-native';
import * as Location from 'expo-location';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AreaSelectPanel } from '../components/AreaSelectPanel';
import {
  LandLayers, MeasureLayer, ScentConeLayer, ShapeLayer, TrackLayer, WaypointMarkers, scentConePolygon,
} from '../components/MapLayers';
import { MyLocationIndicator } from '../components/MyLocation';
import { NavBanner, NavControls, NavLine } from '../components/Navigation';
import { ParcelCard } from '../components/ParcelCard';
import { SearchPinCard, SearchPinMarker } from '../components/SearchPin';
import { C, Icon, type IconName } from '../components/ui';
import { useLandFeatures } from '../hooks/useLandFeatures';
import { useMyLocation } from '../hooks/useMyLocation';
import { buildStyle } from '../lib/basemaps';
import { degToCardinal, distanceM, formatArea, formatCoord, formatDistance, polygonAreaM2, type CoordFormat } from '../lib/geo';
import { useMapBus } from '../lib/mapBus';
import { addWaypoint, listShapes, listWaypoints, saveShape, type Shape, type Waypoint } from '../lib/markups';
import { useSettings } from '../lib/settings';
import { LAUNCH_ZOOM, locateOnLaunch } from '../lib/startLocation';
import { useTracking, visibleTracksGeoJSON } from '../lib/tracking';
import { currentPeriod, getForecast, type HourlyPeriod } from '../lib/weather';
import type { Bbox } from '../lib/sources';

const EMPTY_FC: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
const FORMATS: CoordFormat[] = ['dd', 'dms', 'mgrs'];

export default function MapScreen() {
  const insets = useSafeAreaInsets();
  const mapRef = useRef<MapRef>(null);
  const camRef = useRef<CameraRef>(null);
  const settings = useSettings();
  const { mode, setMode, flyTarget, selectedKey, select, setView, center, scentCone, setScentCone, searchPin, setSearchPin, navTarget, setNavTarget } = useMapBus();
  const tracking = useTracking();
  const { fc, status } = useLandFeatures();

  // follow mode turns off automatically when something asks the map to fly elsewhere
  const [followSince, setFollowSince] = useState<number | null>(null);
  const follow = followSince !== null && (!flyTarget || followSince > flyTarget.ts);
  const setFollow = useCallback((on: boolean | ((f: boolean) => boolean)) => {
    setFollowSince((prev) => {
      const cur = prev !== null && (!useMapBus.getState().flyTarget || prev > useMapBus.getState().flyTarget!.ts);
      const next = typeof on === 'function' ? on(cur) : on;
      return next ? Date.now() : null;
    });
  }, []);
  const { location: me, status: meStatus } = useMyLocation();
  const [mapBearing, setMapBearing] = useState(0);

  const navigating = !!navTarget && mode === 'browse';
  const endNavigation = useCallback(() => {
    setNavTarget(null);
    setFollow(false);
  }, [setNavTarget, setFollow]);

  // Navigation started: frame both you and the target once.
  const framedNavId = useRef<string | null>(null);
  useEffect(() => {
    if (!navTarget) {
      framedNavId.current = null;
      return;
    }
    if (!me || framedNavId.current === navTarget.id + navTarget.mode) return;
    framedNavId.current = navTarget.id + navTarget.mode;
    const [a, b] = [me.coord, navTarget.coord];
    camRef.current?.fitBounds([Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])], {
      padding: { top: 220, bottom: 200, left: 60, right: 60 },
      duration: 800,
    });
  }, [navTarget, me]);

  // Follow mode: keep the map centered on you as you move.
  useEffect(() => {
    if (follow && me) camRef.current?.easeTo({ center: me.coord, duration: 600 });
  }, [follow, me]);

  const locationUnavailable = useCallback(() => {
    Alert.alert(
      'Location not available',
      meStatus === 'denied'
        ? 'Cheap Hunter needs location permission. Allow it in Android Settings → Apps → Cheap Hunter → Permissions.'
        : 'Waiting for a GPS fix. Make sure location is on; outdoors works best.',
    );
  }, [meStatus]);

  const onLocatePress = useCallback(() => {
    if (follow) {
      setFollow(false);
      return;
    }
    if (!me) {
      locationUnavailable();
      return;
    }
    camRef.current?.flyTo({ center: me.coord, zoom: Math.max(useMapBus.getState().zoom, 16), duration: 700 });
    setFollow(true);
  }, [follow, me, setFollow, locationUnavailable]);

  /** Save a waypoint where you're standing, then open it to pick the type / add notes. */
  const markMyLocation = useCallback(async () => {
    if (!me) return locationUnavailable();
    const id = await addWaypoint(me.coord[0], me.coord[1]);
    router.push({ pathname: '/waypoint/[id]', params: { id, isNew: '1' } });
  }, [me, locationUnavailable]);

  const [waypoints, setWaypoints] = useState<Waypoint[]>([]);
  const [tracksFc, setTracksFc] = useState<GeoJSON.FeatureCollection>(EMPTY_FC);
  const [shapes, setShapes] = useState<Shape[]>([]);
  const [measurePts, setMeasurePts] = useState<[number, number][]>([]);
  const [measurePoly, setMeasurePoly] = useState(false);
  const [wind, setWind] = useState<HourlyPeriod | null>(null);
  const [coneOrigin, setConeOrigin] = useState<[number, number] | null>(null);
  const [saveName, setSaveName] = useState<string | null>(null);
  /** Parcel under the search pin, outlined like a tapped parcel. */
  const [pinLandKey, setPinLandKey] = useState<string | null>(null);

  const mapStyle = useMemo(() => buildStyle(settings.basemap), [settings.basemap]);
  const initialView = useMemo(() => ({ center: settings.lastCenter, zoom: settings.lastZoom }), []); // eslint-disable-line react-hooks/exhaustive-deps

  // Center on the user at launch (unless they start moving the map first).
  const userMovedMap = useRef(false);
  useEffect(() => {
    locateOnLaunch({
      userMoved: () => userMovedMap.current,
      onFix: (center, refine) => camRef.current?.flyTo({ center, zoom: LAUNCH_ZOOM, duration: refine ? 800 : 0 }),
    });
  }, []);

  const reloadMarkups = useCallback(() => {
    listWaypoints().then(setWaypoints);
    listShapes().then(setShapes);
    visibleTracksGeoJSON().then(setTracksFc);
  }, []);
  useFocusEffect(reloadMarkups);
  useEffect(() => {
    visibleTracksGeoJSON().then(setTracksFc);
  }, [tracking.version]);

  // fly requests from search / lists
  useEffect(() => {
    if (!flyTarget) return;
    if (flyTarget.bbox) camRef.current?.fitBounds(flyTarget.bbox, { padding: { top: 120, bottom: 220, left: 40, right: 40 }, duration: 900 });
    else if (flyTarget.center) camRef.current?.flyTo({ center: flyTarget.center, zoom: flyTarget.zoom ?? 15, duration: 900 });
  }, [flyTarget]);

  // scent cone: wind from cached/online NWS forecast
  useEffect(() => {
    if (!scentCone) return;
    let cancelled = false;
    (async () => {
      let origin: [number, number] | null = scentCone.origin === 'user' ? null : scentCone.origin;
      if (!origin) {
        const pos = await Location.getLastKnownPositionAsync().catch(() => null);
        origin = pos ? [pos.coords.longitude, pos.coords.latitude] : center;
      }
      try {
        const res = await getForecast(origin[1], origin[0], true);
        const p = res ? currentPeriod(res.forecast) : undefined;
        if (cancelled) return;
        if (!p || p.windFromDeg == null) throw new Error('No wind data');
        setWind(p);
        setConeOrigin(origin);
      } catch {
        if (!cancelled) {
          Alert.alert('No wind data', 'Wind comes from the National Weather Service. Open Conditions once while you have signal to cache it for this area.');
          setScentCone(null);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [scentCone]); // eslint-disable-line react-hooks/exhaustive-deps

  const onRegionDidChange = useCallback((e: any) => {
    const { center: c, zoom, bounds, bearing } = e.nativeEvent;
    setMapBearing(bearing ?? 0);
    setView(c, bounds as Bbox, zoom);
    useSettings.getState().set({ lastCenter: c, lastZoom: zoom });
    if (e.nativeEvent.userInteraction) {
      userMovedMap.current = true;
      setFollow(false);
    }
  }, [setView, setFollow]);

  const onPress = useCallback(async (e: any) => {
    const { lngLat, point } = e.nativeEvent;
    if (mode === 'measure') {
      setMeasurePts((p) => [...p, lngLat]);
      return;
    }
    if (mode === 'selectArea') return;
    const feats = await mapRef.current?.queryRenderedFeatures(point, { layers: ['parcel-fill', 'public-fill'] }).catch(() => []);
    const hit = feats?.find((f) => f.properties?.kind === 'parcel') ?? feats?.[0];
    select(hit?.properties?.key ?? null);
  }, [mode, select]);

  const onLongPress = useCallback(async (e: any) => {
    if (mode !== 'browse') return;
    const [lon, lat] = e.nativeEvent.lngLat;
    const id = await addWaypoint(lon, lat);
    router.push({ pathname: '/waypoint/[id]', params: { id, isNew: '1' } });
  }, [mode]);

  const toggleRecord = async () => {
    try {
      if (tracking.activeId) await tracking.stop();
      else await tracking.start();
    } catch (err: any) {
      Alert.alert('Track recording', err?.message ?? String(err));
    }
  };

  const measureDist = measurePts.reduce((sum, p, i) => (i ? sum + distanceM(measurePts[i - 1], p) : 0), 0);
  const measureText = measurePoly && measurePts.length >= 3
    ? `${formatArea(polygonAreaM2(measurePts), settings.units)} · perimeter ${formatDistance(measureDist + distanceM(measurePts[measurePts.length - 1], measurePts[0]), settings.units)}`
    : measurePts.length >= 2
      ? formatDistance(measureDist, settings.units)
      : 'Tap the map to add points';

  const coneFeature = useMemo(
    () => (scentCone && coneOrigin && wind?.windFromDeg != null ? scentConePolygon(coneOrigin, wind.windFromDeg, settings.scentConeLengthM, wind.windMph) : null),
    [scentCone, coneOrigin, wind, settings.scentConeLengthM],
  );

  const cycleFormat = () => settings.set({ coordFormat: FORMATS[(FORMATS.indexOf(settings.coordFormat) + 1) % FORMATS.length] });

  return (
    <View style={{ flex: 1, backgroundColor: '#ddd' }}>
      <Map
        ref={mapRef}
        style={{ flex: 1 }}
        mapStyle={mapStyle}
        onRegionDidChange={onRegionDidChange}
        onPress={onPress}
        onLongPress={onLongPress}
        compass
        compassPosition={{ top: insets.top + 70, left: 12 }}
        scaleBar
        scaleBarPosition={{ bottom: 110, left: 12 }}
        attributionPosition={{ bottom: 92, right: 8 }}
        logo={false}
      >
        <Camera
          ref={camRef}
          initialViewState={initialView}
        />
        <LandLayers
          fc={fc}
          selectedKey={selectedKey ?? (searchPin ? pinLandKey : null)}
          showLabels={settings.showOwnerLabels}
          parcelOpacity={settings.parcelOpacity}
          showContacts={settings.showContacts}
        />
        {settings.showShapes ? <ShapeLayer shapes={shapes} /> : null}
        {settings.showTracks ? <TrackLayer fc={tracksFc} /> : null}
        {coneFeature ? <ScentConeLayer feature={coneFeature} /> : null}
        {navTarget && me ? <NavLine from={me.coord} target={navTarget} /> : null}
        {mode === 'measure' ? <MeasureLayer points={measurePts} polygon={measurePoly} /> : null}
        {me ? (
          <MyLocationIndicator
            location={me}
            mapBearing={mapBearing}
            onPress={() => {
              select(null);
              setSearchPin({ coord: me.coord, label: 'Your location' });
            }}
          />
        ) : null}
        {searchPin ? <SearchPinMarker pin={searchPin} onPress={() => select(null)} /> : null}
        {settings.showWaypoints ? (
          <WaypointMarkers waypoints={waypoints} onPress={(w) => router.push({ pathname: '/waypoint/[id]', params: { id: w.id } })} />
        ) : null}
      </Map>

      {mode === 'selectArea' ? <View pointerEvents="none" style={[st.frame, { top: insets.top + 8 }]} /> : null}

      {/* top bar */}
      <View style={[st.top, { top: insets.top + 8 }]}>
        {navigating ? (
          <>
            <NavBanner me={me?.coord ?? null} target={navTarget!} onStop={endNavigation} />
            {tracking.activeId ? (
              <Pressable style={st.recording} onPress={() => router.push('/tracks')}>
                <View style={st.recDot} />
                <Text style={st.recText}>Recording track</Text>
              </Pressable>
            ) : null}
          </>
        ) : (
          <>
        <Pressable style={st.search} onPress={() => router.push('/search')}>
          <Icon name="magnify" size={20} color={C.sub} />
          <Text style={st.searchText}>Search owners, places, coordinates</Text>
        </Pressable>
        <Pressable style={st.coord} onPress={cycleFormat}>
          <Text style={st.coordText} numberOfLines={1}>{formatCoord(center[0], center[1], settings.coordFormat)}</Text>
          {status.fetching || status.loading ? <ActivityIndicator size="small" color="#fff" /> : null}
        </Pressable>
        {status.message && mode === 'browse' ? <Text style={st.hint}>{status.message}</Text> : null}
        {tracking.activeId ? (
          <Pressable style={st.recording} onPress={() => router.push('/tracks')}>
            <View style={st.recDot} />
            <Text style={st.recText}>Recording track</Text>
          </Pressable>
        ) : null}
        {coneFeature && wind ? (
          <Pressable style={st.windPill} onPress={() => setScentCone(null)}>
            <Icon name="weather-windy" size={16} color="#fff" />
            <Text style={st.recText}>Wind {wind.windDir} {wind.windMph} mph · scent → {degToCardinal((wind.windFromDeg! + 180) % 360)}</Text>
            <Icon name="close" size={14} color="#fff" />
          </Pressable>
        ) : null}
          </>
        )}
      </View>

      {/* right controls */}
      <View style={[st.fabs, { top: insets.top + 110 }]} pointerEvents={navigating ? 'none' : 'auto'}>
        {navigating ? null : (
          <>
        <Fab icon="layers-outline" onPress={() => router.push('/layers')} />
        <Fab icon={follow ? 'navigation' : me ? 'crosshairs-gps' : 'crosshairs'} active={follow} onPress={onLocatePress} />
        <Fab icon="map-marker-plus" onPress={markMyLocation} />
        <Fab icon="weather-windy" active={!!scentCone} onPress={() => setScentCone(scentCone ? null : { origin: 'user' })} />
          </>
        )}
      </View>

      {/* bottom */}
      <View style={[st.bottom, { paddingBottom: insets.bottom + 8 }]}>
        {selectedKey && mode === 'browse' && !navigating ? (
          <View style={{ marginBottom: 10 }}>
            <ParcelCard key={selectedKey} featureKey={selectedKey} onClose={() => select(null)} />
          </View>
        ) : null}
        {searchPin && !selectedKey && mode === 'browse' && !navigating ? (
          <View style={{ marginBottom: 10 }}>
            <SearchPinCard key={searchPin.coord.join(',')} pin={searchPin} onLand={setPinLandKey} onClose={() => setSearchPin(null)} />
          </View>
        ) : null}

        {mode === 'measure' ? (
          <View style={st.measure}>
            <Text style={st.measureText}>{measureText}</Text>
            {saveName !== null ? (
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                <TextInput style={st.measureInput} value={saveName} onChangeText={setSaveName} placeholder="Name this area" placeholderTextColor="#aaa" autoFocus />
                <MiniBtn label="Save" onPress={async () => {
                  await saveShape(saveName.trim() || (measurePoly ? 'Hunt area' : 'Route'), measurePoly ? 'polygon' : 'line', measurePts);
                  setSaveName(null);
                  setMeasurePts([]);
                  setMode('browse');
                  reloadMarkups();
                }} />
              </View>
            ) : (
              <View style={st.measureBtns}>
                <MiniBtn label={measurePoly ? 'Area' : 'Distance'} icon={measurePoly ? 'vector-polygon' : 'vector-line'} onPress={() => setMeasurePoly((p) => !p)} />
                <MiniBtn label="Undo" icon="undo" onPress={() => setMeasurePts((p) => p.slice(0, -1))} />
                <MiniBtn label="Save" icon="content-save-outline" onPress={() => measurePts.length >= 2 && setSaveName('')} />
                <MiniBtn label="Done" icon="check" onPress={() => { setMeasurePts([]); setMode('browse'); }} />
              </View>
            )}
          </View>
        ) : null}

        {navigating ? <NavControls target={navTarget!} following={follow} onFollow={onLocatePress} onEnd={endNavigation} /> : null}

        {mode === 'browse' && !navigating ? (
          <View style={st.toolbar}>
            <Tool icon="map-marker-multiple-outline" label="Waypoints" onPress={() => router.push('/waypoints')} />
            <Tool icon={tracking.activeId ? 'stop-circle' : 'record-circle-outline'} label={tracking.activeId ? 'Stop' : 'Track'} color={tracking.activeId ? C.accent : undefined} onPress={toggleRecord} onLongPress={() => router.push('/tracks')} />
            <Tool icon="ruler" label="Measure" onPress={() => { select(null); setMode('measure'); }} />
            <Tool icon="download-circle-outline" label="Offline" onPress={() => router.push('/downloads')} />
            <Tool icon="weather-partly-cloudy" label="Hunt Wx" onPress={() => router.push('/conditions')} />
            <Tool icon="cog-outline" label="Settings" onPress={() => router.push('/more')} />
          </View>
        ) : null}
      </View>

      {mode === 'selectArea' ? <AreaSelectPanel onDone={() => { setMode('browse'); router.push('/downloads'); }} /> : null}
    </View>
  );
}

function Fab({ icon, onPress, active }: { icon: IconName; onPress: () => void; active?: boolean }) {
  return (
    <Pressable onPress={onPress} style={[st.fab, active && { backgroundColor: C.brand }]}>
      <Icon name={icon} size={22} color={active ? '#fff' : C.ink} />
    </Pressable>
  );
}

function Tool({ icon, label, onPress, onLongPress, color }: { icon: IconName; label: string; onPress: () => void; onLongPress?: () => void; color?: string }) {
  return (
    <Pressable style={st.tool} onPress={onPress} onLongPress={onLongPress}>
      <Icon name={icon} size={24} color={color ?? '#fff'} />
      <Text style={[st.toolText, color ? { color } : null]}>{label}</Text>
    </Pressable>
  );
}

function MiniBtn({ label, icon, onPress }: { label: string; icon?: IconName; onPress: () => void }) {
  return (
    <Pressable style={st.mini} onPress={onPress}>
      {icon ? <Icon name={icon} size={16} color="#fff" /> : null}
      <Text style={st.miniText}>{label}</Text>
    </Pressable>
  );
}

const st = StyleSheet.create({
  top: { position: 'absolute', left: 12, right: 12, gap: 8, alignItems: 'flex-start' },
  search: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fff', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, elevation: 4, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 5 },
  searchText: { color: C.sub, fontSize: 15 },
  coord: { flexDirection: 'row', gap: 8, alignItems: 'center', backgroundColor: C.dark, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 },
  coordText: { color: '#fff', fontSize: 12, fontVariant: ['tabular-nums'] },
  hint: { backgroundColor: 'rgba(255,255,255,0.92)', color: C.ink, fontSize: 12, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5, overflow: 'hidden' },
  recording: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.accent, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 },
  recDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#fff' },
  recText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  windPill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#b71c1c', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 },
  fabs: { position: 'absolute', right: 12, gap: 10 },
  fab: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', elevation: 4, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 4 },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  toolbar: { flexDirection: 'row', justifyContent: 'space-around', backgroundColor: C.dark, marginHorizontal: 10, borderRadius: 16, paddingVertical: 8 },
  tool: { alignItems: 'center', gap: 2, minWidth: 52 },
  toolText: { color: '#fff', fontSize: 10, fontWeight: '600' },
  measure: { backgroundColor: C.dark, marginHorizontal: 10, borderRadius: 16, padding: 12 },
  measureText: { color: '#fff', fontSize: 18, fontWeight: '700', textAlign: 'center' },
  measureBtns: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10, gap: 6 },
  measureInput: { flex: 1, backgroundColor: '#fff', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, color: C.ink },
  mini: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(255,255,255,0.15)', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8 },
  miniText: { color: '#fff', fontWeight: '600', fontSize: 13 },
  frame: { position: 'absolute', left: 6, right: 6, bottom: 6, borderWidth: 3, borderColor: '#ffeb3b', borderRadius: 6 },
});
