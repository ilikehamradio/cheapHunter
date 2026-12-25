<script setup lang="ts">
import { Camera, MediaTypeSelection } from '@capacitor/camera';
import { Capacitor } from '@capacitor/core';
import { IonContent, IonPage, onIonViewDidEnter, onIonViewWillLeave, useIonRouter } from '@ionic/vue';
import * as maplibregl from 'maplibre-gl';
import type { Map as MlMap, RasterTileSource } from 'maplibre-gl';
// MapLibre finds its worker next to its own bundle by default, which Vite moves; point it at the real file.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import AreaSelectPanel from '../components/AreaSelectPanel.vue';
import CompassRose from '../components/CompassRose.vue';
import GpsMeter from '../components/GpsMeter.vue';
import MapToolbar from '../components/MapToolbar.vue';
import NavBanner from '../components/NavBanner.vue';
import NavControls from '../components/NavControls.vue';
import ParcelCard from '../components/ParcelCard.vue';
import SearchPinCard from '../components/SearchPinCard.vue';
import MoveHandle from '../components/MoveHandle.vue';
import SpotCard from '../components/SpotCard.vue';
import SpotChooser, { type ChooserRow } from '../components/SpotChooser.vue';
import MdiIcon from '../components/ui/MdiIcon.vue';
import { choose, confirmDialog, showAlert, toast } from '../composables/dialogs';
import { useLandFeatures } from '../composables/useLandFeatures';
import { mapTapClosesSpot, spotsNearPoint, stackedSpots, tapGroup, tapSpot, useSpotBack } from '../composables/spotSelection';
import { requestCompassPermission, retryLocation, useHeading, useMyLocation } from '../composables/useMyLocation';
import { BASEMAPS, buildStyle, capFocusZoom, focusMaxZoom, TILE_PROTOCOL } from '../lib/basemaps';
import { focusZoom } from '../lib/facing';
import { adjustChanged, adjustValid, moved, movedM, previewName, previewSpots, saveAdjust, spotAdjust } from '../lib/spotAdjust';
import { ensureMapRuntime } from '../map/setup';
import { MOVE_ZOOM } from '../map/moveHandle';
import { coordLines, stampImage } from '../lib/coordPhoto';
import { startTrackAsked, stopTrackAsked } from '../composables/trackStop';
import { swallowGhostTap } from '../lib/ghostTap';
import { coordMenu as buildCoordMenu, coordSource, SOURCE_CAPTION } from '../lib/coordShare';
import { markSpotSheet } from '../lib/markSpot';
import { chooseFromGallery } from '../lib/platform/gallery';
import { copyText, shareImage, shareText } from '../lib/platform/share';
import { circlePolygon, degToCardinal, distanceM, formatArea, formatCoord, formatDistance, polygonAreaM2, type CoordFormat } from '../lib/geo';
import { mapBus } from '../lib/mapBus';
import { mapNet, OFFLINE_TEXT, offlineState, tileResult, watchConnection } from '../lib/mapOffline';
import { TRAVEL_MODES, type TravelMode } from '../lib/navigation';
import { listShapes, listWaypoints, saveShape, type Shape, type Waypoint } from '../lib/markups';
import { setSettings, settings } from '../lib/settings';
import type { Bbox } from '../lib/sources';
import { LAUNCH_ZOOM, locateOnLaunch } from '../lib/startLocation';
import { getFeature, kvGet, kvSet, type FeatureRow } from '../lib/db';
import { isLandChoice, landChoices } from '../lib/landCard';
import WelcomeCard from '../components/WelcomeCard.vue';
import { tracking, visibleTracksGeoJSON } from '../lib/tracking';
import { createConeWind, windAsOfLabel, windAsOfTime } from '../lib/coneWind';
import type { HourlyPeriod } from '../lib/weather';
import { coneView, onScreen, scentFrom, scentOrigin, windCell, type ScreenArea } from '../lib/scentCone';
import { returnLabel, returnZoom, spotOffCenter } from '../lib/spotReturn';
import {
  EMPTY_FC, facingGeoJSON, GROUPS, installOverlays, measureGeoJSON, navGeoJSON, scentConePolygon, setData, setVisible, shapesGeoJSON, styleLand,
} from '../map/layers';
import {
  groupElement, myLocationElement, searchPinElement, setLabelShown, setMarkerName, setMarkerSelected, setMarkerStacked, waypointElement,
} from '../map/markers';
import { centerMarkCovers, clearOfSelected, groupStacks, guessLabelWidth, labelBox, pinBox, placedLabelW, placeLabels, underOverlay, type Box, type Placed, type ScreenSpot } from '../map/stacking';
import { areaLabelPoint, guessAreaLabel, lineLabelPoint, type Pt } from '../map/labelAnchors';
import { CONTROLS_GAP, controlsBottom } from '../map/mapControls';
import { cardCap, cardComfort, EDIT_FAB_SLOTS, FAB_CLEAR_PX, fabsBeside, fitFabs, overlayBottom, toolsBadge } from '../map/fabFit';
import { compassText, isTurned } from '../map/mapTurn';
import { reloadOnce, watchMapContext, type GlWatch } from '../map/glRecovery';
import { onAppResume } from '../lib/resumeRecovery';
import '../map/markers.css';

const FORMATS: CoordFormat[] = ['dd', 'dms', 'mgrs'];
const router = useIonRouter();
const mapEl = ref<HTMLDivElement | null>(null);
const map = shallowRef<MlMap | null>(null);
const ready = ref(false);

const { fc, status } = useLandFeatures();
// the Offline pill: no connection, or the map's tiles keep failing (see mapOffline.ts)
watchConnection();
const netState = computed(() => offlineState(mapNet));
const { location: me, status: meStatus } = useMyLocation();
const heading = useHeading();
const mapBearing = ref(0);

// ---------- follow mode (turns off when something asks the map to fly elsewhere) ----------
const followSince = ref<number | null>(null);
const follow = computed(() => followSince.value !== null && (!mapBus.flyTarget || followSince.value > mapBus.flyTarget.ts));
const navigating = computed(() => !!mapBus.navTarget && mapBus.mode === 'browse');
const setFollow = (on: boolean) => (followSince.value = on ? Date.now() : null);
/**
 * "Turns with me" (the compass's choice, settings.mapTurns): while following you, the map turns so the way you face
 * points up, like a car GPS. A pan ends following (the map stays as it is) but not the choice: My location turns it
 * again.
 */
const headingUp = computed(() => settings.mapTurns && follow.value && !navigating.value);
// remembered for next launch (navigation's own following isn't: navigation doesn't survive a restart)
watch(follow, () => {
  if (navigating.value) return;
  setSettings({ lastFollow: follow.value ? 'follow' : 'off' });
});

function endNavigation() {
  mapBus.setNavTarget(null);
  setFollow(false);
}

// ---------- markups ----------
const waypoints = ref<Waypoint[]>([]);
const shapes = ref<Shape[]>([]);
const tracksFc = shallowRef<GeoJSON.FeatureCollection>(EMPTY_FC);
async function reloadMarkups() {
  [waypoints.value, shapes.value, tracksFc.value] = await Promise.all([listWaypoints(), listShapes(), visibleTracksGeoJSON()]);
  // the selected spot was deleted (on its edit page, the Spots list): back to every spot
  const sel = mapBus.selectedSpot;
  if (sel && !waypoints.value.some((w) => w.id === sel)) mapBus.selectSpot(null);
}
// a spot deleted from its card (or put back with Undo)
watch(() => mapBus.markupsVersion, () => void reloadMarkups());

// ---------- the selected spot (see composables/spotSelection.ts) ----------
/** The map page is the one showing (Ionic keeps it alive under the others). */
const mapShowing = ref(false);
let glWatch: GlWatch | null = null;
let stopResume: (() => void) | null = null;
onIonViewWillLeave(() => (mapShowing.value = false));
/** Spots stacked under one tap ("Which spot?"), or land overlapping under it ("Which one?"), or null. */
const choosing = ref<ChooserRow[] | null>(null);
// Android back closes what's open on the map (a move, quick edit, the chooser, the spot, land card, search pin,
// Measure, the area picker, navigation) one at a time, before it leaves the map
useSpotBack(() => mapShowing.value, choosing, {
  navigating: () => navigating.value,
  endMeasure: () => endMeasure(),
  endArea: () => (mapBus.setMode('browse'), router.push('/downloads')), // like its Cancel
  endNav: async () => {
    if (await confirmDialog('Stop navigating?', 'The line to your spot and the distance go away. You can start again from the spot.', 'Stop')) endNavigation();
  },
});
const selectedSpot = computed(() => (mapBus.selectedSpot ? (waypoints.value.find((w) => w.id === mapBus.selectedSpot) ?? null) : null));
/** "Measure from here": measuring, starting at the spot. */
function measureFromSpot(w: Waypoint) {
  mapBus.setMode('measure');
  measurePts.value = [{ c: [w.lon, w.lat], name: w.name }];
}
/** The land card's "Measure": measuring, starting where the land was tapped. */
function measureFromLand(c: [number, number]) {
  mapBus.select(null);
  mapBus.setMode('measure');
  measurePts.value = [{ c }];
}
/**
 * The card's quick edit is open and the map was tapped (empty map, another marker): changes are saved as it closes,
 * with no "Keep your changes?" sheet (A14, like the permission tracker); the card's Cancel is the way to drop them.
 * A blank name can't be saved: the quick edit stays open and says so. Returns true when it's closed (or wasn't open).
 */
async function settleAdjust(): Promise<boolean> {
  if (!spotAdjust.editing) return true;
  if (!adjustChanged()) {
    spotAdjust.cancel();
    return true;
  }
  if (!adjustValid()) {
    void toast('Give the spot a name to save it, or tap Cancel');
    return false;
  }
  await saveAdjust();
  await reloadMarkups();
  return true;
}
/** The quick edit opened: the card grew; glide the spot (and its cone) into the clear map above it. */
function liftForAdjust() {
  void nextTick(() => {
    const m = map.value;
    const w = selectedSpot.value;
    const card = bottomEl.value?.querySelector('.spot-card');
    if (!m || !w || !card) return;
    const box = m.getContainer().getBoundingClientRect();
    const r = clearMapArea(m, card.getBoundingClientRect().top - box.top);
    // the spot in the middle of the clear map (left of the map buttons, between the search bar and the card), zoomed
    // so its cone (any way it turns) fits there: about 110 px long, less on a short screen
    const reach = Math.max(40, Math.min(110, (r.bottom - r.top) / 2 - 12, (r.right - r.left) / 2 - 12));
    const fz = spotFocusZoom(w);
    // moving: close enough that a pixel is about half a meter, and no closer (the topo has no more detail)
    const zoom = spotAdjust.editing?.moving ? MOVE_ZOOM : fz === null ? m.getZoom() : fz + Math.log2(reach / 110);
    const want = { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
    const p = m.project([w.lon, w.lat]);
    if (Math.hypot(p.x - want.x, p.y - want.y) > 30 || Math.abs(zoom - m.getZoom()) > 0.3) {
      m.easeTo({ center: [w.lon, w.lat], zoom, offset: [want.x - box.width / 2, want.y - box.height / 2], duration: 400 });
    }
  });
}
/**
 * The map left clear on screen (pixels in the map): below the search bar and GPS pills, above `bottom` (a card's top),
 * left of the map buttons on the right.
 */
function clearMapArea(m: MlMap, bottom: number) {
  const box = m.getContainer().getBoundingClientRect();
  const wrap = m.getContainer().parentElement;
  const fabs = wrap?.querySelector('.fabs')?.getBoundingClientRect();
  const right = fabs && fabs.width ? fabs.left - box.left - 6 : box.width;
  // under whatever shows at the top (the search bar, the coordinate and GPS pills, the wind label)
  const tops = [...(wrap?.querySelectorAll(':scope > .top > *') ?? [])].map((el) => el.getBoundingClientRect()).filter((r) => r.width && r.height);
  return { left: 0, right, top: overlayBottom(tops, box.top), bottom };
}
/**
 * Short phones: the tallest a card may be (px), so at least Layers and More stay clear above it (see map/fabFit.ts). The
 * card scrolls inside past that, and its bottom (with its actions) always sits just above the toolbar.
 */
const cardRoom = ref<number | null>(null);
/** The round map buttons, top to bottom (the compass, last, switches North up / Turns with me). */
type FabId = 'layers' | 'locate' | 'mark' | 'scent' | 'compass';
const fabIds = computed<FabId[]>(() => ['layers', 'locate', 'mark', 'scent', 'compass']);
/** The map buttons that fit above the card or panel at the bottom, and those behind More (null: all fit). */
const fabFit = ref<{ shown: FabId[]; more: FabId[] } | null>(null);
const fabOn = (id: FabId) => !fabFit.value || fabFit.value.shown.includes(id);
/** Cap the card, then show the map buttons that fit above it (or the measure panel, or the toolbar); the rest go in More. */
function fitControls() {
  const b = bottomEl.value;
  const fabs = b?.parentElement?.querySelector('.fabs');
  if (!b || !fabs) return void (fabFit.value = null);
  const fabsTop = fabs.getBoundingClientRect().top;
  // the card grows upward from where its bottom sits (just above the toolbar)
  const slot = b.querySelector('.card-slot');
  const slotBottom = slot?.getBoundingClientRect().bottom ?? 0;
  const tops = () =>
    [...b.querySelectorAll(':scope > :not(.card-slot, .spot-return), .card-slot > *')] // (the Back to button is beside the card, not under the buttons)
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width && r.height)
      .map((r) => r.top);
  // north up and not turning with you: the compass steps aside first (nothing to put back), so a card or panel doesn't
  // push My location behind Map tools just to keep it
  const optional = !settings.mapTurns && !mapTurned.value;
  // a panel at the bottom (Measure, navigation): the map credits (USGS The National Map ⓘ) sit just above it, under the
  // buttons' labels, so the buttons fit above the credits too (a 320 px phone: no label under the chip)
  // (placed CONTROLS_GAP above the panel: see measureControls; measured from the panel, as it may not have moved yet)
  const credit = slot ? 0 : (b.parentElement?.querySelector('.maplibregl-ctrl-bottom-right')?.getBoundingClientRect().height ?? 0);
  const bare = slot ? [] : tops();
  const panelTops = bare.length && credit ? [...bare, Math.min(...bare) - CONTROLS_GAP - credit] : bare;
  const ids = fabsBeside(fabIds.value, optional, (n) =>
    slot ? cardComfort(slotBottom, fabsTop, n) : !panelTops.length || fitFabs(fabIds.value, Math.min(...panelTops) - FAB_CLEAR_PX - fabsTop).shown.length >= n,
  );
  // the quick edit (not a move: that wants the map) gets the room of one more button for its sliders
  const editing = !!spotAdjust.editing && !spotAdjust.editing.moving;
  cardRoom.value = slot ? cardCap(slotBottom, fabsTop, ids.length, undefined, editing ? EDIT_FAB_SLOTS : undefined) : null;
  const t = slot ? tops() : panelTops;
  const fit = t.length ? fitFabs(ids, Math.min(...t) - FAB_CLEAR_PX - fabsTop) : null;
  fabFit.value = fit && fit.shown.length < fabIds.value.length ? fit : null;
}
// the quick edit's card grew once it got more room (short phone, see fitControls): glide the spot into the clear map again
watch(cardRoom, () => {
  if (spotAdjust.editing && !spotAdjust.editing.moving) liftForAdjust();
});
/** Each round button's icon, also on its row under Map tools and on the Map tools button itself. */
const fabIcon = (id: FabId) =>
  ({ layers: 'layers-outline', locate: me.value ? 'crosshairs-gps' : 'crosshairs', mark: 'map-marker-plus', scent: 'weather-windy', compass: 'compass-outline' })[id];
/** Each round button's words (its label), the same under Map tools. */
const fabWords = (id: FabId) =>
  ({
    layers: 'Layers',
    locate: follow.value && me.value ? 'My location (following you)' : 'My location',
    mark: 'Mark spot',
    scent: mapBus.scentCone ? 'Scent cone (on)' : 'Scent cone',
    compass: `Compass: ${compass.value.label}`,
  })[id];
const tools = computed(() => toolsBadge(fabFit.value?.more ?? [], (id) => fabWords(id).replace(/ \(.*\)$/, '')));
/** Map tools (short phones with a card open): the map buttons that didn't fit, in a list with their icons. */
async function onFabTools() {
  const pick = await choose<FabId>('Map tools', (fabFit.value?.more ?? []).map((id) => ({ text: fabWords(id), value: id, icon: fabIcon(id) })));
  if (pick === 'layers') router.push('/layers');
  else if (pick === 'locate') void onLocatePress();
  else if (pick === 'mark') void markSpot();
  else if (pick === 'scent') mapBus.setScentCone(mapBus.scentCone ? null : { origin: 'user' });
  else if (pick === 'compass') void onCompassPress();
}
// a spot's quick edit ends when its card goes (another spot, closed, measuring or navigating)
watch([() => selectedSpot.value?.id, () => mapBus.mode, navigating], ([id]) => {
  if (spotAdjust.editing && (spotAdjust.editing.id !== id || mapBus.mode !== 'browse' || navigating.value)) spotAdjust.cancel();
});
/** A spot's marker tapped: with others stacked under the tap, ask which; else select it. */
async function onSpotTap(w: Waypoint) {
  if (!(await settleAdjust())) return;
  const m = map.value;
  const stack = m ? stackedSpots(w, waypoints.value, (c) => { const p = m.project(c); return [p.x, p.y]; }) : [w];
  if (stack.length > 1) choosing.value = stack;
  else select(w);
}
/** The zoom that shows a selected spot's cone past its marker, capped where the basemap's detail runs out. */
const spotFocusZoom = (w: Waypoint) => focusZoom(w, 110, focusMaxZoom(settings.basemap));
/** How far up a selected spot is moved so its card (above the toolbar) doesn't cover it. */
const CARD_LIFT_PX = 110;
/** A spot selected by a tap low on the screen: glide it up, clear of the card that opens below. */
function keepAboveCard(w: Waypoint) {
  const m = map.value;
  if (!m) return;
  const h = m.getContainer().clientHeight;
  const zoom = Math.max(m.getZoom(), spotFocusZoom(w) ?? 0);
  if (m.project([w.lon, w.lat]).y > h - 330 || zoom > m.getZoom() + 0.05) {
    // centered left of the map buttons on the right, so the spot and its cone stay clear of them too
    const r = clearMapArea(m, h);
    m.easeTo({ center: [w.lon, w.lat], zoom, offset: [(r.right - m.getContainer().clientWidth) / 2, -CARD_LIFT_PX], duration: 500 });
  }
}
/** Picked in "Which spot?" or "Which one?": a spot is selected (its card has Edit); land opens its card. */
function chooseSpot(w: ChooserRow) {
  choosing.value = null;
  if (isLandChoice(w)) {
    mapBus.select(w.key, w.at);
    return;
  }
  mapBus.selectSpot(w.id);
  keepAboveCard(w);
}
let chooseSeq = 0;
/** "Which one?": a row per piece of land under the tap (named by public land name or parcel ID), then the spots. */
async function chooseAt(keys: string[], near: Waypoint[], at: [number, number]) {
  const seq = ++chooseSeq;
  const rows = (await Promise.all(keys.map((k) => getFeature(k)))).filter((r): r is FeatureRow => !!r);
  if (seq !== chooseSeq || mapBus.mode !== 'browse') return;
  const lands = landChoices(rows, at);
  if (lands.length + near.length > 1) {
    mapBus.select(null);
    choosing.value = [...lands, ...near];
  } else mapBus.select(lands[0]?.key ?? null, at);
}
function select(w: Waypoint) {
  const was = mapBus.selectedSpot;
  tapSpot(w.id);
  if (was !== w.id) keepAboveCard(w);
}

onIonViewDidEnter(() => {
  mapShowing.value = true;
  void reloadMarkups();
  map.value?.resize();
  // its drawing surface may have been taken away while another screen or app was in front
  glWatch?.check();
  if (pendingFly) fly(pendingFly);
  if (coneShowPending) showConeSoon();
});
watch(() => tracking.version, async () => (tracksFc.value = await visibleTracksGeoJSON()));

// ---------- measure ----------
/** Measure points: tapped on the map, or a spot / your location (those keep a name for the readout). */
type MeasurePt = { c: [number, number]; name?: string };
const measurePts = ref<MeasurePt[]>([]);
const measureCoords = computed(() => measurePts.value.map((p) => p.c));
const measurePoly = ref(false);
const saveName = ref<string | null>(null);
const measureText = computed(() => {
  const pts = measureCoords.value;
  const dist = pts.reduce((sum, p, i) => (i ? sum + distanceM(pts[i - 1], p) : 0), 0);
  if (measurePoly.value && pts.length >= 3) {
    return `${formatArea(polygonAreaM2(pts), settings.units)} · perimeter ${formatDistance(dist + distanceM(pts[pts.length - 1], pts[0]), settings.units)}`;
  }
  return pts.length >= 2 ? formatDistance(dist, settings.units) : 'Tap the map or a spot to add points';
});
/** "Big oak → Truck": the ends of a distance, when either is a spot or you. */
const measureEnds = computed(() => {
  const pts = measurePts.value;
  if (measurePoly.value || pts.length < 2) return '';
  const a = pts[0].name;
  const b = pts[pts.length - 1].name;
  return a || b ? `${a ?? 'Point'} → ${b ?? 'Point'}` : '';
});
function addMeasurePt(p: MeasurePt) {
  measurePts.value = [...measurePts.value, p];
}
/** Add a spot (nearest the map center first) or your location as the next point. */
async function measureFromList() {
  const opts: { text: string; value: string }[] = [];
  if (me.value) opts.push({ text: 'My location', value: 'me' });
  const c = mapBus.center;
  const near = [...waypoints.value].sort((x, y) => distanceM(c, [x.lon, x.lat]) - distanceM(c, [y.lon, y.lat]));
  for (const w of near.slice(0, 30)) opts.push({ text: `${w.name} · ${formatDistance(distanceM(c, [w.lon, w.lat]), settings.units)}`, value: w.id });
  if (!opts.length) return toast('No spots yet. Tap the map to add points.');
  const pick = await choose('Next point: one of your spots, or you', opts);
  if (!pick) return;
  if (pick === 'me' && me.value) return addMeasurePt({ c: me.value.coord, name: 'You' });
  const w = waypoints.value.find((x) => x.id === pick);
  if (w) addMeasurePt({ c: [w.lon, w.lat], name: w.name });
}
async function saveMeasure() {
  await saveShape(saveName.value?.trim() || (measurePoly.value ? 'Hunt area' : 'Route'), measurePoly.value ? 'polygon' : 'line', measureCoords.value);
  saveName.value = null;
  measurePts.value = [];
  mapBus.setMode('browse');
  await reloadMarkups();
}
function endMeasure() {
  measurePts.value = [];
  saveName.value = null;
  mapBus.setMode('browse');
}

// ---------- scent cone (see lib/scentCone.ts) ----------
const wind = ref<HourlyPeriod | null>(null);
/** When the saved copy the wind shown comes from was fetched, if it couldn't be refreshed (the label says so). */
const windAsOf = ref<number | null>(null);
const windAsOfText = computed(() => (windAsOf.value != null ? windAsOfLabel(windAsOf.value) : null));
/** Just the time ("6:42 AM"): the label's "Wind " word drops out on a narrow phone. */
const windAsOfAt = computed(() => (windAsOf.value != null ? windAsOfTime(windAsOf.value) : null));
/** Where the map center was when the cone was turned on: its start with no spot selected and no GPS fix. */
const coneCenter = ref<[number, number] | null>(null);
/** The cone's start: the selected spot (where it is while being moved), else the asked-for spot, you, the map center. */
const coneOrigin = computed(() => {
  const sel = selectedSpot.value ? previewSpots([selectedSpot.value])[0] : null;
  return scentOrigin(mapBus.scentCone, sel ? [sel.lon, sel.lat] : null, me.value?.coord ?? null, coneCenter.value);
});
const coneFeature = computed(() =>
  mapBus.scentCone && coneOrigin.value && wind.value?.windFromDeg != null
    ? scentConePolygon(coneOrigin.value, wind.value.windFromDeg, settings.scentConeLengthM, wind.value.windMph)
    : null,
);
watch(
  () => mapBus.scentCone,
  (cone) => {
    wind.value = null;
    windAsOf.value = null;
    coneCenter.value = cone ? [mapBus.center[0], mapBus.center[1]] : null;
  },
  { immediate: true },
);
// the wind where the cone starts (lib/coneWind.ts): a saved copy at once, then kept fresh while the cone is on (each
// hour, back in the app, signal back); looked up again when the cone moves to another weather cell, not as you walk
const coneWind = createConeWind(
  (w) => {
    wind.value = w.period;
    windAsOf.value = w.asOf;
  },
  () => {
    if (!mapBus.scentCone) return;
    mapBus.setScentCone(null);
    void showAlert('No wind data', 'Wind comes from the National Weather Service. Open Conditions once while you have signal to cache it for this area.');
  },
);
watch(
  [() => mapBus.scentCone, () => (coneOrigin.value ? windCell(coneOrigin.value) : null)],
  ([cone, cell], old) => {
    const origin = coneOrigin.value;
    if (!cone) return coneWind.stop();
    if (!cell || !origin) return;
    if (old && old[0] !== cone) coneWind.stop(); // turned on again (or from somewhere else): a new start
    void coneWind.start(origin[1], origin[0]);
  },
  { immediate: true },
);
const refreshWind = () => void (mapBus.scentCone && coneWind.refresh());
window.addEventListener('online', refreshWind);
onBeforeUnmount(() => {
  window.removeEventListener('online', refreshWind);
  coneWind.stop();
});
/** The wind label's second line: where the cone starts ("From: Ridge stand", "From: you", "From: map center"). */
const coneFrom = computed(() => scentFrom(mapBus.scentCone, selectedSpot.value ? previewName(selectedSpot.value.id, selectedSpot.value.name) : null, !!me.value));
/** The cone's start is off screen, or under the buttons, the pills or the card: the label says "tap to show". */
const coneHidden = ref(false);
/**
 * The map left clear for the cone (pixels in the map): below the search bar and the pills (the wind label too),
 * left of the map buttons, above the card or the toolbar.
 */
function coneArea(m: MlMap): ScreenArea {
  const box = m.getContainer().getBoundingClientRect();
  const wrap = m.getContainer().parentElement;
  const top = wrap?.querySelector('.top')?.getBoundingClientRect();
  const b = bottomEl.value?.getBoundingClientRect();
  const r = clearMapArea(m, b && b.height ? b.top - box.top : box.height);
  return { ...r, top: Math.max(r.top, top && top.height ? top.bottom - box.top + 6 : r.top) };
}
const conePixels = (m: MlMap) => {
  const o = coneOrigin.value;
  const f = coneFeature.value;
  if (!o || !f || f.geometry.type !== 'Polygon') return null;
  const px = (c: number[]): [number, number] => {
    const p = m.project(c as [number, number]);
    return [p.x, p.y];
  };
  return { origin: px(o), pts: f.geometry.coordinates[0].map(px) };
};
function checkConeShown() {
  const m = map.value;
  const c = m && ready.value ? conePixels(m) : null;
  coneHidden.value = !!(m && c && !onScreen(c.origin, coneArea(m)));
}
/**
 * Bring the cone into the clear map: not off screen, not under the map buttons, the pills or the card (zoomed out
 * a little if it's long; see coneView). Not while following you (you're kept in the middle then), navigating or
 * moving a spot.
 */
function showCone() {
  const m = map.value;
  const c = m && ready.value ? conePixels(m) : null;
  if (!m || !c || follow.value || navigating.value || moveTarget.value || !m.getContainer().clientWidth) return;
  const v = coneView(c.origin, c.pts, coneArea(m));
  if (!v) return;
  const box = m.getContainer();
  m.easeTo({
    center: coneOrigin.value!, zoom: m.getZoom() + v.zoomDelta,
    offset: [v.originAt[0] - box.clientWidth / 2, v.originAt[1] - box.clientHeight / 2], duration: 600,
  });
}
/** Where the cone starts, as a key: it's brought into view once for each start (a spot, you, a place), not as you walk. */
const coneStart = computed(() => {
  const cone = mapBus.scentCone;
  if (!cone) return null;
  if (selectedSpot.value) return `spot:${selectedSpot.value.id}`;
  return cone.origin === 'user' ? (me.value ? 'me' : 'center') : `at:${cone.origin.join(',')}`;
});
let coneShownFor: string | null = null;
/** Asked while the map was hidden behind another screen (Spots, a spot's page): done once it shows again. */
let coneShowPending = false;
/** showCone after the card opens and any glide (to the picked spot, from a list) ends. */
function showConeSoon() {
  coneShowPending = false;
  void nextTick(() => {
    const m = map.value;
    if (!m) return;
    if (!mapShowing.value || !m.getContainer().clientWidth || pendingFly) return void (coneShowPending = true);
    if (m.isMoving()) m.once('moveend', () => requestAnimationFrame(showCone));
    else requestAnimationFrame(showCone);
  });
}
watch([() => !!coneFeature.value, coneStart], ([drawn, key]) => {
  if (!key) coneShownFor = null;
  if (!drawn || !key || key === coneShownFor) return;
  coneShownFor = key;
  showConeSoon();
});
watch(coneFeature, () => void nextTick(checkConeShown));

// ---------- "Back to <spot>" (see lib/spotReturn.ts) ----------
/** The map was moved by you (or follows you) since the spot was picked or flown back to: not by the app's own glides. */
let movedFromSpot = false;
/** The selected spot is off the middle of the clear map, or off screen, after you moved the map: the button shows. */
const spotAway = ref(false);
const spotReturnShown = computed(
  () => spotAway.value && !!selectedSpot.value && mapBus.mode === 'browse' && !navigating.value && !choosing.value && !spotAdjust.editing?.moving,
);
watch(() => mapBus.selectedSpot, () => {
  movedFromSpot = false;
  spotAway.value = false;
});
watch(follow, (on) => {
  if (on && selectedSpot.value) movedFromSpot = true;
});
/** Checked once the map stops (and as the card changes size), not while it moves: the button doesn't flicker. */
function checkSpotAway() {
  const m = map.value;
  const w = selectedSpot.value ? previewSpots([selectedSpot.value])[0] : null;
  if (!m || !w || !movedFromSpot || !ready.value || !m.getContainer().clientWidth) return void (spotAway.value = false);
  const p = m.project([w.lon, w.lat]);
  spotAway.value = spotOffCenter([p.x, p.y], coneArea(m));
}
/** The button: fly back to the spot, into the middle of the clear map, close enough to see it (and its cone). */
function returnToSpot() {
  const m = map.value;
  const sel = selectedSpot.value;
  if (!m || !sel) return;
  const w = previewSpots([sel])[0];
  setFollow(false);
  movedFromSpot = false;
  spotAway.value = false;
  const r = coneArea(m);
  const box = m.getContainer();
  const zoom = returnZoom(m.getZoom(), spotFocusZoom(sel), (z, cur) => capFocusZoom(z, settings.basemap, cur));
  m.flyTo({
    center: [w.lon, w.lat], zoom, duration: 800,
    offset: [(r.left + r.right) / 2 - box.clientWidth / 2, (r.top + r.bottom) / 2 - box.clientHeight / 2],
  });
  // a scent cone from the spot: brought into view whole once there (it may run past the edge at the new zoom)
  if (mapBus.scentCone) m.once('moveend', () => requestAnimationFrame(showCone));
}

// ---------- location ----------
/** `markInstead`: Mark spot was pressed; the alert offers to mark the spot at the + on the map center, so nobody's stuck. */
async function locationUnavailable(markInstead = false) {
  const msg =
    meStatus.value === 'denied'
      ? Capacitor.getPlatform() === 'web'
        ? 'Cheap Hunter needs location permission. On iPhone: Settings → Privacy & Security → Location Services → Safari Websites → While Using the App. Then reopen Cheap Hunter.'
        : 'Cheap Hunter needs location permission. Allow it in Android Settings → Apps → Cheap Hunter → Permissions.'
      : 'Waiting for a GPS fix. Make sure location is on; outdoors works best.';
  if (!markInstead) return showAlert('Location not available', msg);
  if (await confirmDialog('Location not available', msg, 'Mark at the + instead')) openNewWaypoint(mapBus.center[0], mapBus.center[1]);
}
/**
 * My location: center on you and follow you (north up, or turning with you if the compass says "Turns with me"). It
 * does only that: tapped again while following, it just centers on you again. Moving the map stops following.
 */
async function onLocatePress() {
  requestCompassPermission(); // the arrow on your dot turns with the compass too
  // refused before (perhaps by mistake at first start): ask again, and say so if it's still no
  if (!me.value && meStatus.value === 'denied' && !(await retryLocation())) return locationUnavailable();
  if (!me.value) return locationUnavailable();
  if (follow.value) return void map.value?.easeTo({ center: me.value.coord, duration: 500 });
  map.value?.flyTo({ center: me.value.coord, zoom: Math.max(mapBus.zoom, 16), duration: 700 });
  setFollow(true);
}
/**
 * The compass under the map buttons switches "North up" ⇄ "Turns with me" (remembered). Turned by hand with north up
 * chosen, it first just puts north back up. "Turns with me" turns the map around you, so it starts following you too.
 */
async function onCompassPress() {
  requestCompassPermission();
  if (settings.mapTurns || mapTurned.value) {
    setSettings({ mapTurns: false });
    map.value?.easeTo({ bearing: 0, duration: 500 });
    return;
  }
  if (!me.value && meStatus.value === 'denied' && !(await retryLocation())) return locationUnavailable();
  if (!me.value) return locationUnavailable();
  setSettings({ mapTurns: true });
  if (facingHeading.value === null) void toast('No compass reading yet — the map will turn once you start moving');
  if (!follow.value) {
    map.value?.flyTo({ center: me.value.coord, zoom: Math.max(mapBus.zoom, 16), duration: 700 });
    setFollow(true);
  }
}
// ---------- first start: a welcome card (where you are, three tips), once ----------
const WELCOME_KV = 'welcome-seen';
const welcome = ref(false);
void kvGet<number>(WELCOME_KV).then((r) => (welcome.value = !r));
function welcomeDone() {
  welcome.value = false;
  void kvSet(WELCOME_KV, Date.now());
}
/** "Use my location" on the welcome card: ask (again) for location, then center on you once there's a fix. */
async function welcomeLocate() {
  if (!me.value && meStatus.value === 'denied' && !(await retryLocation())) return locationUnavailable();
  const go = (c: [number, number]) => map.value?.flyTo({ center: c, zoom: Math.max(mapBus.zoom, LAUNCH_ZOOM), duration: 700 });
  if (me.value) return go(me.value.coord);
  void toast('Waiting for a GPS fix. Outdoors works best.');
  const stop = watch(me, (v) => {
    if (!v) return;
    stop();
    go(v.coord);
  });
}
/**
 * Mark spot: following you, the spot goes where you stand; otherwise a sheet asks "Where I'm standing" or "At the + on
 * the map" (lib/markSpot.ts), with press-and-hold named as a shortcut.
 */
async function markSpot() {
  const acc = me.value?.accuracy;
  const sheet = markSpotSheet({
    following: follow.value,
    haveFix: !!me.value,
    within: acc != null && Number.isFinite(acc) ? formatDistance(Math.round(acc), settings.units) : null,
    denied: meStatus.value === 'denied',
  });
  if (!sheet) return markMyLocation();
  // fixed at the tap: the map may move while the sheet is open
  const [lon, lat] = mapBus.center;
  const pick = await choose(sheet.header, sheet.options, { subHeader: sheet.subHeader });
  if (pick === 'me') return markMyLocation();
  if (pick === 'center') return openNewWaypoint(lon, lat);
}
/** Open a new (unsaved) waypoint where you're standing: pick the type / name, then Save. */
async function markMyLocation() {
  if (!me.value && meStatus.value === 'denied') await retryLocation();
  if (!me.value) return locationUnavailable(true);
  openNewWaypoint(me.value.coord[0], me.value.coord[1]);
}
function openNewWaypoint(lon: number, lat: number) {
  return router.push({ path: '/spot/new', query: { lon: lon.toFixed(7), lat: lat.toFixed(7) } });
}
async function toggleRecord() {
  try {
    if (tracking.activeId) await stopTrackAsked(() => router.push('/tracks'));
    else await startTrackAsked();
  } catch (err: any) {
    await showAlert('Track recording', err?.message ?? String(err));
  }
}
watch(
  () => tracking.error,
  (e) => e && showAlert('Track recording', e),
);

const pinLandKey = ref<string | null>(null);
const FORMAT_NAMES: Record<CoordFormat, string> = { dd: 'decimal degrees', dms: 'degrees, minutes, seconds', mgrs: 'military grid (MGRS)' };
const centerText = computed(() => formatCoord(mapBus.center[0], mapBus.center[1], settings.coordFormat));

/** Whose coordinates the pill shows (lib/coordShare.ts): you while following with a fix, else the map center. */
const coordSrc = computed(() => coordSource(follow.value, !!me.value));
const meText = computed(() => (me.value ? formatCoord(me.value.coord[0], me.value.coord[1], settings.coordFormat) : null));
const pillText = computed(() => (coordSrc.value === 'me' && meText.value ? meText.value : centerText.value));
/** The + on the map center: shown whenever the pill (or the menu) talks about the map center. */
const showCenterMark = computed(() => coordSrc.value === 'center' && mapBus.mode === 'browse' && !navigating.value && !moveTarget.value);
/** The + would sit on the selected pin (or the spot a scent cone was asked from): hidden then, so the pin reads. */
const centerOnPin = ref(false);
function checkCenterMark() {
  const m = map.value;
  if (!m || !ready.value || !showCenterMark.value) return void (centerOnPin.value = false);
  const pins: { x: number; y: number; selected?: boolean }[] = [];
  const sel = selectedSpot.value ? previewSpots([selectedSpot.value])[0] : null;
  if (sel && settings.showWaypoints) pins.push({ ...m.project([sel.lon, sel.lat]), selected: true });
  const asked = mapBus.scentCone?.origin;
  if (asked && asked !== 'user') pins.push(m.project(asked));
  const box = m.getContainer();
  centerOnPin.value = centerMarkCovers(box.clientWidth / 2, box.clientHeight / 2, pins);
}

/** Tap the coordinates: share your position (or, named as such, the map center) on a photo, as text, or copy it. */
async function coordMenu() {
  // both fixed at the tap (you may walk on, or the map may move, while picking)
  const center = mapBus.center;
  const mine = me.value?.coord ?? null;
  const nextFormat = FORMAT_NAMES[FORMATS[(FORMATS.indexOf(settings.coordFormat) + 1) % FORMATS.length]];
  const menu = buildCoordMenu({ source: coordSrc.value, haveFix: !!mine, meText: meText.value, centerText: centerText.value, nextFormat });
  const action = await choose(menu.header, menu.options);
  if (!action) return;
  if (action === 'format') return setSettings({ coordFormat: FORMATS[(FORMATS.indexOf(settings.coordFormat) + 1) % FORMATS.length] });
  const useMe = action.endsWith('-me') && !!mine;
  const [lon, lat] = useMe ? mine! : center;
  const what = useMe ? 'My location' : 'Map center';
  const pick = action.startsWith('photo') ? 'camera' : action.startsWith('gallery') ? 'gallery' : action.startsWith('share') ? 'text' : 'copy';
  const { stamp, text } = coordLines(lon, lat, settings.coordFormat);
  if (pick === 'copy') {
    await copyText(text.split('\n')[0]);
    return toast(useMe ? 'Your position copied' : 'Map center copied');
  }
  if (pick === 'text') {
    if ((await shareText(text, what)) === 'copied') await toast(useMe ? 'Your position copied' : 'Map center copied');
    return;
  }
  try {
    const r =
      pick === 'camera'
        ? await Camera.takePhoto({ quality: 85, correctOrientation: true })
        : (await chooseFromGallery({ mediaType: MediaTypeSelection.Photo, quality: 85, limit: 1 })).results[0];
    if (!r) return;
    const photo = await (await fetch(r.webPath ?? r.uri!)).blob();
    const img = await stampImage(photo, stamp);
    const res = await shareImage(img, { text, title: what, filename: `location-${Date.now()}.jpg` });
    if (res === 'downloaded') await toast('Photo saved and coordinates copied (this browser can’t share files)');
  } catch (e: any) {
    if (/cancel/i.test(String(e?.message ?? e))) return;
    await showAlert(
      pick === 'camera' ? 'Camera' : 'Photos',
      `${e?.message ?? e}. ${Capacitor.getPlatform() === 'android' ? 'Allow camera / photo access in Android Settings → Apps → Cheap Hunter.' : ''}`,
    );
  }
}

// ---------- the map ----------
let userMovedMap = false;
let wpMarkers: maplibregl.Marker[] = [];
/** Spot id -> its marker element, to highlight the selected one. */
let wpEls = new Map<string, HTMLElement>();
let pinMarker: maplibregl.Marker | null = null;
let meMarker: maplibregl.Marker | null = null;

let viewTimer: ReturnType<typeof setTimeout> | undefined;
let saveViewTimer: ReturnType<typeof setTimeout> | undefined;
let lastViewAt = 0;
function emitView(m: MlMap) {
  clearTimeout(viewTimer);
  viewTimer = undefined;
  lastViewAt = performance.now();
  const c = m.getCenter();
  const b = m.getBounds();
  const center: [number, number] = [c.lng, c.lat];
  mapBus.setView(center, [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()] as Bbox, m.getZoom());
  // saving settings writes the whole file: not on every step while following you
  clearTimeout(saveViewTimer);
  saveViewTimer = setTimeout(() => setSettings({ lastCenter: center, lastZoom: m.getZoom(), lastBearing: m.getBearing() }), 1500);
}
/** While the map glides after you, `moveend` fires every frame; report the view a few times a second. */
function queueView(m: MlMap) {
  if (viewTimer) return;
  viewTimer = setTimeout(() => emitView(m), Math.max(0, 300 - (performance.now() - lastViewAt)));
}

onMounted(() => {
  ensureMapRuntime();
  const m = new maplibregl.Map({
    container: mapEl.value!,
    style: buildStyle(settings.basemap),
    center: settings.lastCenter,
    zoom: settings.lastZoom,
    bearing: settings.lastBearing,
    attributionControl: { compact: true },
    maxPitch: 0,
    dragRotate: true,
  });
  m.touchPitch.disable();
  m.addControl(new maplibregl.ScaleControl({ unit: settings.units === 'metric' ? 'metric' : 'imperial' }), 'bottom-left');
  // a toast sits above the map credits' ⓘ too, never over it (composables/dialogs.ts toastAnchor)
  for (const c of ['bottom-left', 'bottom-right']) m.getContainer().querySelector(`.maplibregl-ctrl-${c}`)?.setAttribute('data-toast-anchor', '');
  map.value = m;
  // back in the app: redraw the map, or get its WebGL surface back (map/glRecovery.ts)
  glWatch = watchMapContext(m, { onScreen: () => mapShowing.value && document.visibilityState !== 'hidden', giveUp: () => reloadOnce() });
  stopResume = onAppResume(() => {
    glWatch?.check();
    refreshWind(); // the scent cone's wind may be old by now
  });
  if (import.meta.env.DEV) (window as unknown as { __map: MlMap }).__map = m; // for driving the map in tests

  // no signal: the map says so (the Offline pill), rather than just going blank
  m.on('error', (e: any) => {
    if (e?.sourceId === 'basemap') tileResult(false);
  });
  m.on('data', (e: any) => {
    if (e?.sourceId === 'basemap' && e.dataType === 'source' && e.tile) tileResult(true);
  });
  // asked before the map existed ("Show on map" or a search result with the app reopened on another screen): the
  // request waits for the map to load, then it's carried out (else the map stayed on the last saved view)
  if (mapBus.flyTarget) pendingFly = mapBus.flyTarget;
  m.on('load', () => {
    installOverlays(m);
    ready.value = true;
    emitView(m);
    if (pendingFly) fly(pendingFly);
  });
  m.on('moveend', (e) => {
    mapBearing.value = m.getBearing();
    // any gesture leaves follow mode, except zooming while navigating (that zooms around you)
    if ((e as any).originalEvent) {
      emitView(m);
      userMovedMap = true;
      if (!navigating.value) setFollow(false);
    } else queueView(m);
    kick(); // an animation (fly to you, re-center) just ended: carry on following
  });
  m.on('rotate', () => (mapBearing.value = m.getBearing()));
  // stacked spots: group badges and label collisions, once the map stops (see layoutStacks)
  m.on('moveend', queueStackLayout);
  m.on('resize', queueStackLayout);
  // area labels (saved shapes, public land names) go where they fit on the clear map, once the map stops
  m.on('moveend', queueAreaLabels);
  m.on('resize', queueAreaLabels);
  // the + on the map center hides while it's on the selected pin; the wind label says when the cone is off screen
  m.on('move', checkCenterMark);
  m.on('moveend', checkConeShown);
  // a drag, pinch or wheel starts a move by you (the app's own glides have no originalEvent; a drag's moveend may come
  // from its glide after you let go, so it's caught at the start)
  m.on('movestart', (e) => {
    if ((e as any).originalEvent && selectedSpot.value) movedFromSpot = true;
  });
  m.on('moveend', checkSpotAway);
  m.on('resize', fitControls);
  // the credits opened or closed (ⓘ): fit the buttons above them again
  const creditCorner = m.getContainer().querySelector('.maplibregl-ctrl-bottom-right');
  if (creditCorner && typeof ResizeObserver !== 'undefined') new ResizeObserver(() => fitControls()).observe(creditCorner);
  // markers sliding under the search bar, the pills, the buttons or the card fade and take no taps
  m.on('move', queueFadeCovered);
  m.on('dragstart', (e) => {
    userMovedMap = true;
    // a two-finger pinch also starts a "drag"; while navigating that's a zoom, not scouting
    const touches = ((e as any).originalEvent as TouchEvent | undefined)?.touches?.length ?? 0;
    if (navigating.value && touches >= 2) return;
    setFollow(false);
  });
  m.on('click', (e) => {
    if (mapBus.mode === 'measure') {
      addMeasurePt({ c: [e.lngLat.lng, e.lngLat.lat] });
      return;
    }
    if (mapBus.mode === 'selectArea') return;
    // a spot selected (or being picked): this tap only closes it, and opens no parcel; the next tap is a normal one
    if (mapTapClosesSpot(choosing, () => void settleAdjust())) return;
    const feats = m.queryRenderedFeatures(e.point, { layers: ['parcel-fill', 'public-hit'] });
    const at: [number, number] = [e.lngLat.lng, e.lngLat.lat];
    // land overlapping under the tap (a parcel inside public land), or land with a spot right by the tap: "Which one?"
    const keys = [...new Set(feats.map((f) => f.properties?.key as string | undefined).filter((k): k is string => !!k))];
    const near = keys.length ? spotsNearPoint([e.point.x, e.point.y], waypoints.value.filter((w) => wpEls.has(w.id)), (c) => { const p = m.project(c); return [p.x, p.y]; }) : [];
    if (keys.length > 1 || (keys.length && near.length)) {
      void chooseAt(keys, near, at);
      return;
    }
    const hit = feats.find((f) => f.properties?.kind === 'parcel') ?? feats[0];
    mapBus.select((hit?.properties?.key as string) ?? null, at);
  });

  // long-press (touch) or right-click (mouse): drop a waypoint.
  // A touch long-press ALSO fires `contextmenu` in Android's WebView, so contextmenu only counts
  // when no touch happened recently; otherwise one press made two waypoints.
  let pressTimer: ReturnType<typeof setTimeout> | undefined;
  let lastTouch = 0;
  let dropping = false;
  const dropAt = async (lngLat: maplibregl.LngLat) => {
    if (mapBus.mode !== 'browse' || dropping) return;
    dropping = true;
    try {
      // nothing is saved until Save on the waypoint screen
      await openNewWaypoint(lngLat.lng, lngLat.lat);
    } finally {
      dropping = false;
    }
  };
  m.on('touchstart', (e) => {
    touching = e.originalEvent.touches.length;
    lastTouch = Date.now();
    clearTimeout(pressTimer);
    if (e.originalEvent.touches.length !== 1) return;
    const at = e.lngLat;
    pressTimer = setTimeout(() => {
      // the finger is still down: its lift mustn't tap a button on the new spot screen
      if (mapBus.mode === 'browse' && !dropping) swallowGhostTap();
      void dropAt(at);
    }, 600);
  });
  for (const ev of ['touchend', 'touchmove', 'touchcancel', 'movestart'] as const) {
    m.on(ev, (e) => {
      if (ev === 'touchend' || ev === 'touchcancel') {
        touching = (e as maplibregl.MapTouchEvent).originalEvent.touches.length;
        if (!touching) kick();
      }
      if (ev !== 'movestart') lastTouch = Date.now();
      clearTimeout(pressTimer);
    });
  }
  m.on('contextmenu', (e) => {
    e.preventDefault();
    if (Date.now() - lastTouch < 2000) return; // the touch long-press already handled it
    void dropAt(e.lngLat);
  });

  // start the way the app was left: following you if it was (turning with you if the compass says so)
  if (settings.lastFollow !== 'off') {
    setFollow(true); // centers on you once there's a GPS fix
  }
  // otherwise center on the user at launch (unless they start moving the map first)
  else void locateOnLaunch({
    // a late fix (the precise one can take seconds) must not yank the map once you're following,
    // or away from a place something asked to show (a link another app opened Cheap Hunter with)
    userMoved: () => userMovedMap || follow.value || !!mapBus.flyTarget,
    onFix: (center, refine) => m.flyTo({ center, zoom: LAUNCH_ZOOM, duration: refine ? 800 : 0 }),
  });
  void reloadMarkups();
});

onBeforeUnmount(() => {
  cancelAnimationFrame(raf);
  glWatch?.stop();
  stopResume?.();
  cancelAnimationFrame(stackFrame);
  clearTimeout(viewTimer);
  clearTimeout(saveViewTimer);
  map.value?.remove();
});

// ---------- keep the map in sync with app state ----------
const whenReady = (fn: (m: MlMap) => void) => () => {
  if (ready.value && map.value) fn(map.value);
};

watch(() => settings.basemap, (id) => {
  const src = map.value?.getSource('basemap') as RasterTileSource | undefined;
  const bm = BASEMAPS.find((b) => b.id === id) ?? BASEMAPS[0];
  src?.setTiles([`${TILE_PROTOCOL}://${bm.id}/{z}/{x}/{y}`]);
});

watch([ready, fc], whenReady((m) => setData(m, 'land', fc.value)));
watch(
  [ready, () => mapBus.selectedKey, () => (mapBus.searchPin ? pinLandKey.value : null), () => settings.showOwnerLabels, () => settings.parcelOpacity, () => settings.showContacts],
  whenReady((m) =>
    styleLand(m, {
      selectedKey: mapBus.selectedKey ?? (mapBus.searchPin ? pinLandKey.value : null),
      showLabels: settings.showOwnerLabels,
      parcelOpacity: settings.parcelOpacity,
      showContacts: settings.showContacts,
    }),
  ),
);
// area labels follow the land records and saved shapes
watch([ready, fc, shapes], whenReady(() => queueAreaLabels()));
watch([ready, shapes, () => settings.showShapes], whenReady((m) => {
  setData(m, 'shapes', shapesGeoJSON(shapes.value));
  setVisible(m, GROUPS.shapes, settings.showShapes);
}));
watch([ready, tracksFc, () => settings.showTracks], whenReady((m) => {
  setData(m, 'tracks', tracksFc.value);
  setVisible(m, GROUPS.tracks, settings.showTracks);
}));
watch([ready, coneFeature], whenReady((m) => setData(m, 'scent', coneFeature.value ?? EMPTY_FC)));
watch([ready, measurePts, measurePoly, () => mapBus.mode], whenReady((m) =>
  setData(m, 'measure', mapBus.mode === 'measure' ? measureGeoJSON(measureCoords.value, measurePoly.value) : EMPTY_FC),
));
watch([ready, me, () => mapBus.navTarget], whenReady((m) =>
  setData(m, 'nav', mapBus.navTarget && me.value ? navGeoJSON(me.value.coord, mapBus.navTarget.coord) : EMPTY_FC),
));

// waypoints (HTML markers)
watch([ready, waypoints, () => settings.showWaypoints], whenReady((m) => {
  wpMarkers.forEach((x) => x.remove());
  wpEls = new Map();
  wpMarkers = settings.showWaypoints
    ? waypoints.value.map((w) => {
        const el = waypointElement(w, () =>
          // while measuring, a spot is a point to measure to; otherwise it selects the spot (see onSpotTap)
          mapBus.mode === 'measure' ? addMeasurePt({ c: [w.lon, w.lat], name: w.name }) : onSpotTap(w),
        );
        wpEls.set(w.id, el);
        // the pin's center on the spot (the label hangs below), where its field-of-view cone starts
        return new maplibregl.Marker({ element: el, anchor: 'top', offset: [0, -15] }).setLngLat([w.lon, w.lat]).addTo(m);
      })
    : [];
  highlightSelected(m);
}));
/** The selected spot's marker: highlighted and on top; the other labels fade so its label stays readable. */
function highlightSelected(m: MlMap) {
  const sel = selectedSpot.value?.id ?? null;
  for (const [id, el] of wpEls) setMarkerSelected(el, id === sel);
  m.getContainer().classList.toggle('spot-selected', !!sel);
  layoutStacks(m);
  void nextTick(queueStackLayout); // again once the card is up: pushed badges keep clear of it
}
watch([ready, selectedSpot], whenReady(highlightSelected));

// stacked spots (see map/stacking.ts): markers overlapping on screen become one group badge; colliding labels move,
// then shorten, and hide only with no room left
/** Group badges, by their members' ids joined: kept while the same spots stay grouped. */
let groupMarkers = new Map<string, { marker: maplibregl.Marker; el: HTMLElement }>();
/** Measured label widths (a label's width doesn't change; measuring forces a layout, so once each). */
const labelWidths = new WeakMap<HTMLElement, number>();
let stackFrame = 0;
function queueStackLayout() {
  if (stackFrame) return;
  stackFrame = requestAnimationFrame(() => {
    stackFrame = 0;
    if (ready.value && map.value) layoutStacks(map.value);
  });
}
function labelWidth(el: HTMLElement, text: string, selected: boolean) {
  const label = el.querySelector<HTMLElement>('.wp-label');
  if (selected) return label?.offsetWidth || guessLabelWidth(text, 160) + 12;
  let w = labelWidths.get(el);
  if (!w) {
    // the full label's width, not its short form's (a renamed spot is measured again while it may be cut short)
    const short = el.classList.contains('lbl-short');
    if (short) el.classList.remove('lbl-short');
    w = label?.offsetWidth || 0;
    if (short) el.classList.add('lbl-short');
    if (w) labelWidths.set(el, w);
  }
  return w || guessLabelWidth(text);
}
// the quick edit's move: the spot's marker follows the knob (and goes back on Cancel)
let movedId: string | null = null;
watch([() => spotAdjust.editing?.id, () => spotAdjust.editing?.lat, () => spotAdjust.editing?.lon], () => {
  for (const id of new Set([movedId, spotAdjust.editing?.id ?? null])) {
    const i = id ? waypoints.value.findIndex((x) => x.id === id) : -1;
    const w = i >= 0 ? previewSpots([waypoints.value[i]])[0] : null;
    if (w && wpMarkers[i]) wpMarkers[i].setLngLat([w.lon, w.lat]);
  }
  movedId = spotAdjust.editing?.id ?? null;
  queueStackLayout();
});
/** Move mode on the main map: the selected spot's offset handle (MoveHandle), kept clear of the card and the buttons. */
const moveTarget = computed<[number, number] | null>(() => {
  const e = spotAdjust.editing;
  return e?.moving && selectedSpot.value?.id === e.id ? [e.lon, e.lat] : null;
});
// (after moveTarget, which showCenterMark reads)
watch([showCenterMark, selectedSpot, () => mapBus.scentCone, () => spotAdjust.editing?.lat, () => spotAdjust.editing?.lon], () => void nextTick(checkCenterMark));
const moveChip = computed(() => (moved() ? `moved ${formatDistance(movedM(), settings.units)}` : null));
const moveRoom = computed(() => {
  void moveTarget.value; // re-measured as the card changes with each move
  const m = map.value;
  const card = bottomEl.value?.querySelector('.spot-card');
  if (!m || !card) return null;
  const box = m.getContainer().getBoundingClientRect();
  const r = clearMapArea(m, card.getBoundingClientRect().top - box.top - 8);
  return { top: r.top, bottom: r.bottom, left: 8, right: r.right };
});
// the quick edit's rename: the spot's map label follows the name as it's typed, and goes back on Cancel
let renamedId: string | null = null;
watch([() => spotAdjust.editing?.id, () => spotAdjust.editing?.name], () => {
  for (const id of new Set([renamedId, spotAdjust.editing?.id ?? null])) {
    const w = id ? waypoints.value.find((x) => x.id === id) : undefined;
    const el = id ? wpEls.get(id) : undefined;
    if (!w || !el) continue;
    setMarkerName(el, previewName(w.id, w.name));
    labelWidths.delete(el);
  }
  renamedId = spotAdjust.editing?.id ?? null;
  queueStackLayout();
});
/** A group badge tapped: measuring, its first spot is the point; else "Which spot?" lists them. */
async function onGroupTap(members: Waypoint[]) {
  if (!(await settleAdjust())) return;
  if (mapBus.mode === 'measure') addMeasurePt({ c: [members[0].lon, members[0].lat], name: members[0].name });
  else tapGroup(members, choosing);
}
/** Where a pushed badge mustn't land (pixels in the map): under the spot card, or under the map buttons. */
function keepClearBoxes(m: MlMap): Box[] {
  const box = m.getContainer().getBoundingClientRect();
  const wrap = m.getContainer().parentElement;
  const out: Box[] = [];
  for (const el of [bottomEl.value?.querySelector('.card-slot > *'), wrap?.querySelector('.fabs')]) {
    const r = el?.getBoundingClientRect();
    if (r && r.width && r.height) out.push({ x0: r.left - box.left, y0: r.top - box.top, x1: r.right - box.left, y1: r.bottom - box.top });
  }
  return out;
}
/**
 * Everything over the map (pixels in the map), which labels keep clear of: the status bar strip, the search bar and
 * pills, the map buttons, and the card, measure panel or toolbar at the bottom.
 */
function overlayBoxes(m: MlMap): Box[] {
  const box = m.getContainer().getBoundingClientRect();
  const wrap = m.getContainer().parentElement;
  const els = [
    // the pills one by one, not their row (it spans the whole width once it wraps on a narrow phone)
    ...(wrap?.querySelectorAll('.top > :not(.coord-row), .coord-row > *') ?? []),
    wrap?.querySelector('.fabs'),
    bottomEl.value, // the card, panel or toolbar, and the gesture bar strip under it
  ];
  const out: Box[] = [];
  const top = wrap?.querySelector('.top')?.getBoundingClientRect();
  if (top) out.push({ x0: 0, y0: -100, x1: box.width, y1: top.top - box.top });
  for (const el of els) {
    if (el?.classList.contains('card-slot')) continue; // the card in it counts, not the empty slot around it
    const r = el?.getBoundingClientRect();
    if (r && r.width && r.height) out.push({ x0: r.left - box.left, y0: r.top - box.top, x1: r.right - box.left, y1: r.bottom - box.top });
  }
  return out;
}
/**
 * The map left clear for area labels (pixels in the map): below the search bar and pills, above the card or bottom
 * panel, a little in from the edges; and the map buttons, which labels keep clear of inside it.
 */
function labelRoom(m: MlMap): { clear: Box; blockers: Box[] } {
  const box = m.getContainer().getBoundingClientRect();
  const wrap = m.getContainer().parentElement;
  const rel = (el: Element | null | undefined) => {
    const r = el?.getBoundingClientRect();
    return r && r.width && r.height ? { x0: r.left - box.left, y0: r.top - box.top, x1: r.right - box.left, y1: r.bottom - box.top } : null;
  };
  const tops = [...(wrap?.querySelectorAll(':scope > .top > *') ?? [])].map(rel).filter((b): b is Box => !!b);
  const bottoms = [...(bottomEl.value?.querySelectorAll(':scope > :not(.card-slot), .card-slot > *') ?? [])].map(rel).filter((b): b is Box => !!b);
  const fabs = rel(wrap?.querySelector('.fabs'));
  const y0 = Math.max(rel(wrap?.querySelector('.top'))?.y0 ?? 0, ...tops.map((b) => b.y1)) + 6;
  const y1 = Math.min(box.height, ...bottoms.map((b) => b.y0)) - 6;
  return { clear: { x0: 6, y0, x1: box.width - 6, y1 }, blockers: fabs ? [fabs] : [] };
}
// area labels (saved shapes, public land names): one per name, on the clear map (see map/labelAnchors.ts)
let areaFrame = 0;
/** The spots' pins and shown labels on screen, from the last layoutStacks: area labels keep off them. */
let markerBoxes: Box[] = [];
function queueAreaLabels() {
  if (areaFrame) return;
  areaFrame = requestAnimationFrame(() => {
    areaFrame = 0;
    if (ready.value && map.value) layoutAreaLabels(map.value);
  });
}
function layoutAreaLabels(m: MlMap) {
  const { clear, blockers } = labelRoom(m);
  const soft = [...markerBoxes];
  // the map-center + (while it shows)
  const mark = m.getContainer().parentElement?.querySelector('.center-mark')?.getBoundingClientRect();
  const box = m.getContainer().getBoundingClientRect();
  if (mark && mark.width) soft.push({ x0: mark.left - box.left, y0: mark.top - box.top, x1: mark.right - box.left, y1: mark.bottom - box.top });
  const proj = (c: number[]): Pt => {
    const p = m.project([c[0], c[1]]);
    return [p.x, p.y];
  };
  const features: GeoJSON.Feature[] = [];
  const put = (p: Pt | null, kind: string, name: string) => {
    if (!p) return;
    const ll = m.unproject(p);
    features.push({ type: 'Feature', properties: { kind, name }, geometry: { type: 'Point', coordinates: [ll.lng, ll.lat] } });
  };
  // public land: every record of one name labeled once, in the biggest piece on the clear map
  const byName = new Map<string, Pt[][]>();
  if (m.getZoom() >= 10.5) {
    for (const f of fc.value.features) {
      if (f.properties?.kind !== 'public' || !f.properties?.owner) continue;
      const g = f.geometry;
      const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
      const name = String(f.properties.owner);
      const rings = byName.get(name) ?? byName.set(name, []).get(name)!;
      for (const poly of polys) rings.push(poly[0].map(proj));
    }
  }
  for (const [name, rings] of byName) put(areaLabelPoint(rings, guessAreaLabel(name), clear, blockers, soft), 'public', name);
  for (const sh of shapes.value) {
    if (!sh.name) continue;
    const pts = sh.coords.map(proj);
    const size = guessAreaLabel(sh.name);
    put(sh.type === 'polygon' ? areaLabelPoint([pts], size, clear, blockers, soft, true) : lineLabelPoint(pts, size, clear, blockers, soft), 'shape', sh.name);
  }
  setData(m, 'labels', { type: 'FeatureCollection', features });
}
function layoutStacks(m: MlMap) {
  const sel = settings.showWaypoints ? (selectedSpot.value?.id ?? null) : null;
  const box = m.getContainer();
  const margin = 120; // just off screen still counts, so a badge doesn't pop as a stack slides in
  const [wd, ht] = [box.clientWidth, box.clientHeight];
  const byId = new Map<string, Waypoint>();
  const pts: ScreenSpot[] = [];
  if (settings.showWaypoints) {
    // the spot being moved, where it is now
    for (const w of previewSpots(waypoints.value)) {
      if (!wpEls.has(w.id)) continue;
      const p = m.project([w.lon, w.lat]);
      if (p.x < -margin || p.y < -margin || p.x > wd + margin || p.y > ht + margin) continue;
      byId.set(w.id, w);
      pts.push({ id: w.id, x: p.x, y: p.y, created: w.created });
    }
  }
  const { groups, singles } = groupStacks(pts, sel);
  const inGroup = new Set(groups.flat());
  for (const [id, el] of wpEls) setMarkerStacked(el, inGroup.has(id));

  const at = new Map(pts.map((p) => [p.id, p]));
  const placed: Placed[] = [];
  const next = new Map<string, { marker: maplibregl.Marker; el: HTMLElement }>();
  for (const ids of groups) {
    const key = ids.join('|');
    const members = ids.map((id) => byId.get(id)!);
    const lngLat: [number, number] = [members.reduce((s, w) => s + w.lon, 0) / ids.length, members.reduce((s, w) => s + w.lat, 0) / ids.length];
    let g = groupMarkers.get(key);
    if (g) groupMarkers.delete(key);
    else {
      const el = groupElement(members.map((w) => w.name), () => onGroupTap(ids.map((id) => waypoints.value.find((w) => w.id === id)).filter((w): w is Waypoint => !!w)));
      g = { el, marker: new maplibregl.Marker({ element: el, anchor: 'top', offset: [0, -15] }).setLngLat(lngLat).addTo(m) };
    }
    g.marker.setLngLat(lngLat);
    next.set(key, g);
    const xy = ids.map((id) => at.get(id)!);
    placed.push({
      id: key,
      x: xy.reduce((s, p) => s + p.x, 0) / xy.length,
      y: xy.reduce((s, p) => s + p.y, 0) / xy.length,
      w: labelWidth(g.el, `${ids.length} spots`, false),
      rank: Math.min(...members.map((w) => w.created)),
    });
  }
  for (const g of groupMarkers.values()) g.marker.remove();
  groupMarkers = next;
  for (const id of singles) {
    const p = at.get(id)!;
    const w = byId.get(id)!;
    placed.push({ id, x: p.x, y: p.y, w: labelWidth(wpEls.get(id)!, w.name, id === sel), rank: id === sel ? -Infinity : w.created, selected: id === sel });
  }
  // a badge or spot under the selected pin or its label chip: pushed just clear of it (its label is placed where it lands)
  const selItem = placed.find((p) => p.selected);
  const push = selItem ? clearOfSelected(placed.filter((p) => !p.selected), selItem, keepClearBoxes(m)) : new Map<string, [number, number]>();
  const index = new Map(waypoints.value.map((w, i) => [w.id, i]));
  for (const p of placed) {
    const [dx, dy] = push.get(p.id) ?? [0, 0];
    p.x += dx;
    p.y += dy;
    const marker = groupMarkers.get(p.id)?.marker ?? wpMarkers[index.get(p.id) ?? -1];
    marker?.setOffset([dx, dy - 15]);
  }
  const shown = placeLabels(placed, { avoid: overlayBoxes(m), view: { w: wd, h: ht } });
  for (const id of singles) setLabelShown(wpEls.get(id)!, shown.get(id) ?? false, shown.short.has(id));
  for (const [key, g] of groupMarkers) setLabelShown(g.el, shown.get(key) ?? false, shown.short.has(key));
  // the area labels keep off the spots' pins and labels
  markerBoxes = placed.flatMap((p) => {
    const side = shown.get(p.id);
    return [pinBox(p.x, p.y, p.selected), ...(side ? [labelBox(p.x, p.y, placedLabelW(p.w, shown.short.has(p.id)), p.selected, side)] : [])];
  });
  queueAreaLabels();
  queueFadeCovered();
}
/**
 * Markers (spots, badges, the search pin, your dot) that slide under the search bar, the pills, the map buttons or the
 * card fade, and take no taps: a pin peeking out from under the bar plainly sits behind it, and a tap beside the bar
 * never picks a pin hidden under it (see underOverlay and .under-ui in markers.css). Every frame while the map moves.
 */
let fadeFrame = 0;
function queueFadeCovered() {
  if (fadeFrame) return;
  fadeFrame = requestAnimationFrame(() => {
    fadeFrame = 0;
    if (map.value) fadeCovered(map.value);
  });
}
function fadeCovered(m: MlMap) {
  const box = m.getContainer().getBoundingClientRect();
  const over = overlayBoxes(m);
  for (const el of m.getContainer().querySelectorAll<HTMLElement>('.maplibregl-marker')) {
    const r = (el.querySelector('.wp-pin') ?? el).getBoundingClientRect();
    if (!r.width || !r.height) continue; // a stacked spot (its badge stands in) or one off the page
    const pin = { x0: r.left - box.left, y0: r.top - box.top, x1: r.right - box.left, y1: r.bottom - box.top };
    el.classList.toggle('under-ui', underOverlay(pin, over));
  }
}
// spots' field-of-view cones (drawn on the map, so they turn and scale with it): the selected spot's only, if one is
watch(
  // the quick edit's values while it's open: the selected cone turns and widens live as the sliders move
  [
    ready, waypoints, () => settings.showWaypoints, () => selectedSpot.value?.id, () => spotAdjust.editing?.facing, () => spotAdjust.editing?.fov,
    () => spotAdjust.editing?.id, () => spotAdjust.editing?.lat, () => spotAdjust.editing?.lon,
    // the selected cone keeps a least length on screen, so it follows the zoom (in quarter steps; settled views only)
    () => (selectedSpot.value ? Math.round(mapBus.zoom * 4) / 4 : 0),
  ],
  whenReady((m) =>
    setData(m, 'facing', settings.showWaypoints ? facingGeoJSON(previewSpots(waypoints.value), selectedSpot.value?.id, m.getZoom()) : EMPTY_FC),
  ),
);

// search pin
watch([ready, () => mapBus.searchPin], whenReady((m) => {
  pinMarker?.remove();
  pinMarker = null;
  const p = mapBus.searchPin;
  if (p) pinMarker = new maplibregl.Marker({ element: searchPinElement(() => mapBus.select(null)), anchor: 'bottom' }).setLngLat(p.coord).addTo(m);
}));

// you-are-here dot (moved smoothly by the camera loop below), heading arrow
watch([ready, me], whenReady((m) => {
  const loc = me.value;
  if (!loc) return;
  if (!meMarker) {
    meMarker = new maplibregl.Marker({
      element: myLocationElement(() => {
        mapBus.select(null);
        if (me.value) mapBus.setSearchPin({ coord: me.value.coord, label: 'Your location' });
      }),
      anchor: 'center',
      // no rounding to whole pixels: on a 375-pt-wide iPhone the map center is x = 187.5, and as the
      // map turns, rounding flipped between 187 and 188 every frame, so the dot hopped back and forth
      subpixelPositioning: true,
    })
      .setLngLat(shown ?? loc.coord)
      .addTo(m);
    updateArrow();
  }
  onFix(loc);
}));
function updateArrow() {
  const arrow = meMarker?.getElement().querySelector<HTMLElement>('.my-loc-arrow');
  if (!arrow) return;
  arrow.style.display = heading.value === null ? 'none' : 'block';
  if (heading.value === null) return;
  // turning with you: the map turns so the way you face is up, so the arrow simply points up (drawing it as
  // compass minus the map's rotation made it swing during every turn, as the map eases behind)
  // otherwise the marker doesn't rotate with the map, so subtract the map's rotation
  arrow.style.transform = facing.value ? 'none' : `rotate(${heading.value - mapBearing.value}deg)`;
}

// follow mode: keep the map centered on you as you move
// Navigation orientation: "facing" turns the map so the way you face (compass, or GPS course
// while moving) points up. Center (follow) and rotation go in ONE camera move: two separate
// easeTo calls would keep canceling each other.
const facing = computed(() => (navigating.value && settings.navOrientation === 'facing') || headingUp.value);
const facingHeading = computed(() => heading.value ?? me.value?.course ?? null);
watch([heading, mapBearing, facing], updateArrow); // (the you-are-here arrow; needs `facing`, declared just above)
/**
 * While navigating, your position sits horizontally centered and low on the screen (just above the
 * bottom controls), like a car GPS, so most of the map shows what's ahead. Done with camera padding:
 * the map's "center" is pushed down to that spot, so zooming and turning happen around you.
 */
const bottomEl = ref<HTMLElement | null>(null);
/** The scale bar and the map credits (ⓘ): just above the toolbar or panel at the bottom (see map/mapControls.ts). */
const ctrlBottom = ref<number | null>(null);
function measureControls() {
  const b = bottomEl.value;
  const wrap = b?.parentElement;
  if (!b || !wrap) return;
  const tops = [...b.children]
    .filter((el) => !el.classList.contains('card-slot') && !el.classList.contains('spot-return'))
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width && r.height)
    .map((r) => r.top);
  const v = controlsBottom(wrap.getBoundingClientRect().bottom, tops, 0);
  ctrlBottom.value = v || null;
  cardOpen.value = !!b.querySelector('.card-slot > *');
  fitControls();
  queueFadeCovered();
}
/** A card is up (a spot, a parcel, the chooser): the corner controls step out of sight until it closes (they'd peek out
 *  beside it); its X brings them back. */
const cardOpen = ref(false);
/** The panels over the map changed size (the measure panel opened, a card, the wind label): lay everything out again. */
function overlaysChanged() {
  measureControls();
  checkSpotAway();
  queueStackLayout();
  queueAreaLabels();
}
let overlayWatch: ResizeObserver | null = null;
onMounted(() => {
  if (typeof ResizeObserver === 'undefined') return;
  overlayWatch = new ResizeObserver(overlaysChanged);
  const wrap = bottomEl.value?.parentElement;
  // the top bar as a whole, and the pills in it whose width changes without changing its height
  for (const el of [bottomEl.value, wrap?.querySelector('.top'), wrap?.querySelector('.coord'), wrap?.querySelector('.gps-slot')]) if (el) overlayWatch.observe(el);
});
onBeforeUnmount(() => {
  overlayWatch?.disconnect();
  cancelAnimationFrame(areaFrame);
  cancelAnimationFrame(fadeFrame);
});
watch(() => mapBus.mode, () => void nextTick(overlaysChanged));
function navPadding(m: MlMap): maplibregl.PaddingOptions {
  const box = m.getContainer().getBoundingClientRect();
  const h = box.height;
  // measured to the top of the nav controls (not the Re-center button, which comes and goes)
  const controls = bottomEl.value?.querySelector<HTMLElement>('.controls');
  const bottomUi = controls ? box.bottom - controls.getBoundingClientRect().top : 120;
  const y = h - bottomUi - 70; // where your dot goes (room for the accuracy ring)
  return { top: Math.max(0, Math.round(2 * y - h)), bottom: 0, left: 0, right: 0 };
}
/** Drop the padding without the view jumping (keep what's on screen where it is). */
function clearNavPadding() {
  const m = map.value;
  if (!m || !m.getPadding().top) return;
  const el = m.getContainer();
  const c = m.unproject([el.clientWidth / 2, el.clientHeight / 2]);
  m.jumpTo({ center: c, padding: { top: 0, bottom: 0, left: 0, right: 0 } });
  // the jump cancels any running animation, e.g. turning back to north up as navigation ends
  if (!facing.value && Math.abs(m.getBearing()) > 0.5) m.easeTo({ bearing: 0, duration: 500 });
}
const navFollow = computed(() => navigating.value && follow.value);

/**
 * Smooth following. GPS fixes arrive about once a second; instead of a separate eased camera move
 * per fix (which lurches: speed up, stop, speed up), one animation loop glides the dot, and the
 * map with it, from the last fix to the new one over the time between fixes. The compass is
 * eased the same way, so turning with you goes steadily instead of twitching on every reading.
 */
let raf = 0;
let touching = 0;
/** Where the dot is drawn right now, and the glide it's on. */
let shown: [number, number] | null = null;
let glide: { from: [number, number]; to: [number, number]; t0: number; dur: number } | null = null;
let lastFixAt = 0;
let lastFrame = 0;
let lastAccAt = 0;
let accShown = '';
/**
 * Turning with you: the map turns toward the (already smoothed) heading. Standing still it holds until
 * you've turned 2°+, so small wobble doesn't keep nudging it; once turning it follows to within 0.3°.
 */
let turning = false;
let blockedSince: number | null = null;
let followPad: maplibregl.PaddingOptions | undefined;
const turn = (from: number, to: number) => ((to - from + 540) % 360) - 180;

function onFix(loc: NonNullable<typeof me.value>) {
  const now = performance.now();
  const gap = lastFixAt ? now - lastFixAt : 1000;
  lastFixAt = now;
  const target = glide?.to ?? shown;
  if (!shown || !target || distanceM(target, loc.coord) > 300) {
    shown = loc.coord; // first fix or a big jump: no glide
    glide = null;
    // starting out following you on a zoomed-out map (first launch): zoom in on you
    if (follow.value && map.value && ready.value && map.value.getZoom() < 10) map.value.jumpTo({ center: loc.coord, zoom: LAUNCH_ZOOM });
  } else {
    // standing still, the fix wanders around inside its accuracy: keep the dot (and map) put
    const still = (loc.speed ?? 0) < 0.4;
    const d = distanceM(target, loc.coord);
    if (d < 0.5 || (still && d < Math.min(Math.max((loc.accuracy ?? 10) * 0.4, 2), 6))) {
      kick();
      return;
    }
    glide = { from: shown, to: loc.coord, t0: now, dur: Math.min(Math.max(gap, 300), 1500) };
  }
  if (map.value && navFollow.value) followPad = navPadding(map.value);
  kick();
}

function kick() {
  if (!raf) raf = requestAnimationFrame(frame);
}

function frame(now: number) {
  raf = 0;
  const m = map.value;
  if (!m || !ready.value) return;
  const dt = lastFrame ? Math.min(now - lastFrame, 100) : 16;
  lastFrame = now;
  let more = false;

  if (glide) {
    const k = Math.min(1, (now - glide.t0) / glide.dur);
    shown = [glide.from[0] + (glide.to[0] - glide.from[0]) * k, glide.from[1] + (glide.to[1] - glide.from[1]) * k];
    if (k < 1) more = true;
    else glide = null;
  }
  if (shown) meMarker?.setLngLat(shown);

  // accuracy circle: a few times a second is plenty (it's a GeoJSON update)
  const loc = me.value;
  if (loc && shown && (now - lastAccAt > 150 || !more)) {
    const acc = Math.min(loc.accuracy ?? 0, 2000);
    const key = `${shown[0].toFixed(6)},${shown[1].toFixed(6)},${Math.round(acc)}`;
    if (key !== accShown) {
      accShown = key;
      lastAccAt = now;
      setData(m, 'my-accuracy', acc > 3 ? { type: 'Feature', properties: {}, geometry: circlePolygon(shown, acc) } : EMPTY_FC);
    }
  }

  // leave the camera alone while a finger is on the map or another animation (fly to, re-center)
  // runs; but while following, nothing gets to hold the camera for long
  if (touching || m.isMoving()) {
    blockedSince ??= now;
    if (!touching && follow.value && now - blockedSince > 1500) m.stop();
    else {
      kick(); // check again next frame
      return;
    }
  }
  blockedSince = null;
  const cam: maplibregl.JumpToOptions = {};
  if (follow.value && shown) {
    const c = m.getCenter();
    if (Math.abs(c.lng - shown[0]) > 1e-7 || Math.abs(c.lat - shown[1]) > 1e-7) cam.center = shown;
    if (navFollow.value) {
      followPad ??= navPadding(m);
      if (m.getPadding().top !== followPad.top) cam.padding = followPad;
    }
  }
  if (facing.value && facingHeading.value !== null) {
    const cur = m.getBearing();
    const diff = turn(cur, facingHeading.value);
    if (!turning && Math.abs(diff) > 2) turning = true;
    if (turning && Math.abs(diff) < 0.3) turning = false;
    if (turning) {
      // ease toward it (time-based, so it's the same speed at any frame rate)
      cam.bearing = cur + diff * (1 - Math.exp(-dt / 160));
      more = true;
    }
  } else turning = false;
  if (cam.center || cam.bearing !== undefined || cam.padding) m.jumpTo(cam);
  if (more) kick();
  else lastFrame = 0; // idle: the next turn starts from a normal frame step, not a jump
}
watch([follow, facing, facingHeading, navFollow, ready], () => {
  followPad = undefined;
  kick();
});
// back to north up when switching off "facing" or ending navigation; but not when turning with you ended because
// following did (you panned the map: it stays turned; the compass turns it back)
watch(facing, (on) => {
  const panned = settings.mapTurns && !follow.value;
  if (!on && !panned && map.value && Math.abs(map.value.getBearing()) > 0.5) map.value.easeTo({ bearing: 0, duration: 500 });
});
const mapTurned = computed(() => isTurned(mapBearing.value));
const compass = computed(() => compassText(settings.mapTurns, mapTurned.value));
/** While navigating, the compass (in the banner) shows when the map isn't north up. On the map it always shows. */
const showCompassRose = computed(() => facing.value || mapTurned.value);
// the compass came or went: fit the map buttons again (see fitControls)
watch([fabIds, () => settings.mapTurns, mapTurned, () => !!spotAdjust.editing && !spotAdjust.editing.moving], () => void nextTick(fitControls));
function northUp() {
  if (facing.value) setSettings({ navOrientation: 'north' }); // the facing watch turns the map back
  else map.value?.easeTo({ bearing: 0, duration: 500 });
}
/** Switch walking / UTV / truck mid-navigation: re-zooms for the mode and recalculates the ETA. */
async function changeTravelMode() {
  const t = mapBus.navTarget;
  if (!t) return;
  const mode = await choose(
    'Travel mode',
    (Object.keys(TRAVEL_MODES) as TravelMode[]).map((k) => ({ text: `${TRAVEL_MODES[k].label}${k === t.mode ? '  ✓' : ''}`, value: k })),
  );
  if (mode && mode !== t.mode && mapBus.navTarget?.id === t.id) mapBus.setNavTarget({ ...t, mode });
}
function toggleOrientation() {
  requestCompassPermission();
  setSettings({ navOrientation: settings.navOrientation === 'facing' ? 'north' : 'facing' });
  if (settings.navOrientation === 'facing' && facingHeading.value === null) {
    void toast('No compass reading yet — the map will turn once you start moving');
  }
}

// navigation started: follow you, zoomed for the travel mode, with your dot low on the screen
let startedNav: string | null = null;
watch([() => mapBus.navTarget, me, ready], () => {
  const t = mapBus.navTarget;
  const m = map.value;
  if (!t) {
    if (startedNav) clearNavPadding();
    startedNav = null;
    return;
  }
  if (!me.value || !m || !ready.value || startedNav === t.id + t.mode) return;
  startedNav = t.id + t.mode;
  setFollow(true);
  m.easeTo({ center: me.value.coord, zoom: TRAVEL_MODES[t.mode].zoom, padding: navPadding(m), duration: 800 });
});

// while following during navigation, pinch / wheel zoom around you instead of around your fingers
watch(navFollow, (on) => {
  const m = map.value;
  if (!m) return;
  const around = on ? { around: 'center' as const } : undefined;
  m.touchZoomRotate.enable(around);
  m.scrollZoom.enable(around);
});

/** "Re-center" after scouting ahead: back to you, your heading and a useful zoom. */
function recenter() {
  const m = map.value;
  const t = mapBus.navTarget;
  if (!m || !t) return;
  if (!me.value) return locationUnavailable();
  setFollow(true);
  const zoom = m.getZoom() < TRAVEL_MODES[t.mode].zoom - 2 ? TRAVEL_MODES[t.mode].zoom : m.getZoom();
  m.easeTo({
    center: me.value.coord,
    zoom,
    padding: navPadding(m),
    bearing: facing.value && facingHeading.value !== null ? facingHeading.value : facing.value ? m.getBearing() : 0,
    duration: 600,
  });
}

// fly requests from search / lists
// A request made before the map loaded (it may not even have existed: the app reopened on Spots) waits for `load`.
// Ionic hides the map page (display:none) while another page is open; camera moves made then are
// computed against a 0×0 map, so hold them until the page is visible again.
let pendingFly: typeof mapBus.flyTarget = null;
watch(() => mapBus.flyTarget, (t) => fly(t));
function fly(t: typeof mapBus.flyTarget) {
  const m = map.value;
  if (!t || !m) return;
  // hidden (0×0), or not loaded yet: held until the page shows / the map loads
  if (!m.getContainer().clientWidth || !ready.value) {
    pendingFly = t;
    return;
  }
  pendingFly = null;
  if (t.bbox) m.fitBounds(t.bbox, { padding: { top: 120, bottom: 220, left: 40, right: 40 }, duration: 900, maxZoom: capFocusZoom(17, settings.basemap, m.getZoom()) });
  // a selected spot lands above the middle, clear of its card at the bottom
  else if (t.center) {
    // close enough in to see the selected spot's cone past its marker
    const w = t.spotId ? waypoints.value.find((x) => x.id === t.spotId) : undefined;
    // but zoomed in no closer than the basemap has detail for (one level of enlarged tiles at most; the cone is drawn
    // longer); a map you've zoomed closer yourself stays as close
    const zoom = capFocusZoom(Math.max(t.zoom ?? 15, (w && spotFocusZoom(w)) ?? 0), settings.basemap, m.getZoom());
    m.flyTo({ center: t.center, zoom, duration: 900, offset: t.spotId ? [0, -CARD_LIFT_PX] : [0, 0] });
  }
}
</script>

<template>
  <ion-page>
    <ion-content :scroll-y="false">
      <div class="wrap" :class="{ 'card-open': cardOpen, 'spot-editing': !!spotAdjust.editing }" :style="ctrlBottom ? { '--ctrl-bottom': `${ctrlBottom}px` } : undefined">
        <div ref="mapEl" class="map" />
        <!-- moving the selected spot: a crosshair on its place and a knob to drag (outside the map: no pan) -->
        <MoveHandle
          v-if="moveTarget"
          :map="map"
          :lng-lat="moveTarget"
          :room="moveRoom"
          :label="moveChip"
          @move="spotAdjust.setPos"
        />

        <div v-if="mapBus.mode === 'selectArea'" class="frame" />
        <!-- the map center, which the coordinate pill shows when it isn't following you -->
        <div
          v-if="showCenterMark && !centerOnPin"
          class="center-mark"
          :class="{ quiet: !!selectedSpot }"
          data-test="center-mark"
          aria-hidden="true"
        ><MdiIcon name="plus" :size="28" color="#1b1b1b" /></div>

        <!-- top bar -->
        <div class="top">
          <template v-if="navigating">
            <NavBanner
              :me="me?.coord ?? null"
              :target="mapBus.navTarget!"
              :bearing="mapBearing"
              :show-compass="showCompassRose"
              @stop="endNavigation"
              @north-up="northUp"
            />
            <!-- same layer toggles as the main map (basemap, property lines, labels, public land…) -->
            <button class="fab nav-layers" aria-label="Map layers" @click="router.push('/layers')"><MdiIcon name="layers-outline" /></button>
            <button v-if="tracking.activeId" class="pill rec" @click="router.push('/tracks')"><span class="rec-dot" />Recording track</button>
          </template>
          <template v-else>
            <button class="search" @click="router.push('/search')">
              <MdiIcon name="magnify" :size="20" color="var(--ch-sub)" />
              <span>Search places, coordinates</span>
            </button>
            <div class="coord-row">
              <button
                class="pill coord"
                :class="coordSrc"
                :aria-label="`${SOURCE_CAPTION[coordSrc]}: ${pillText}. Share, copy or put on a photo`"
                data-test="coord-pill"
                @click="coordMenu"
              >
                <!-- a place (pin), not "add" (+); the white Share chip says what a tap does (the whole pill is the button) -->
                <MdiIcon :name="coordSrc === 'me' ? 'crosshairs-gps' : 'map-marker'" :size="18" color="#fff" />
                <span class="coord-text">
                  <span class="coord-cap">{{ SOURCE_CAPTION[coordSrc] }}</span>
                  <span>{{ pillText }}</span>
                </span>
                <span v-if="status.fetching" class="spin" />
                <span class="coord-share" aria-hidden="true" data-test="coord-share">
                  <MdiIcon name="share-variant" :size="16" color="#1b1b1b" />Share
                </span>
              </button>
              <!-- in a slot that's always there, so a change in the GPS pill's size ("No GPS fix" → "GPS good · within
                   16 ft") lays the map labels out again (overlayWatch) -->
              <div class="gps-slot"><GpsMeter /></div>
            </div>
            <button v-if="netState" class="pill offline" data-test="offline-pill" @click="router.push('/downloads')">
              <MdiIcon name="wifi-off" :size="16" color="#fff" />
              {{ OFFLINE_TEXT[netState] }}
            </button>
            <div v-if="status.message && mapBus.mode === 'browse'" class="hint">{{ status.message }}</div>
            <button v-if="tracking.activeId" class="pill rec" @click="router.push('/tracks')"><span class="rec-dot" />Recording track</button>
            <!-- tap the label: the cone is brought into view; its X hides it -->
            <div v-if="coneFeature && wind" class="wind-row" data-test="wind-pill">
              <button
                class="pill wind wind-main"
                data-test="wind-show"
                :aria-label="`Wind ${wind.windDir} ${wind.windMph} mph, scent drifts ${degToCardinal((wind.windFromDeg! + 180) % 360)}. ${coneFrom}.${windAsOfText ? ` ${windAsOfText}, from the forecast saved then.` : ''} Show the scent cone`"
                @click="showCone"
              >
                <MdiIcon name="weather-windy" :size="16" color="#fff" />
                <span class="wind-text">
                  <span>Wind {{ wind.windDir }} {{ wind.windMph }} mph · scent → {{ degToCardinal((wind.windFromDeg! + 180) % 360) }}</span>
                  <!-- a long spot name is cut short; when the wind is from a saved copy, its time shows whole (on its own
                       line if there's no room beside the name) -->
                  <span class="wind-from" data-test="wind-from">
                    <span class="wind-from-name">{{ coneFrom }}<template v-if="coneHidden && !windAsOfText"> · tap to show</template></span>
                    <span v-if="windAsOfText" class="wind-asof" data-test="wind-asof"><span class="wind-asof-word">Wind </span>as of {{ windAsOfAt }}<template v-if="coneHidden"> · tap to show</template></span>
                  </span>
                </span>
              </button>
              <button class="pill wind wind-close" aria-label="Hide the scent cone" data-test="wind-close" @click="mapBus.setScentCone(null)">
                <MdiIcon name="close" :size="18" color="#fff" />
              </button>
            </div>
          </template>
        </div>

        <!-- right controls -->
        <div v-if="!navigating" class="fabs">
          <!-- each round button has a short label under it, so nothing needs guessing -->
          <button v-show="fabOn('layers')" class="fab-item" aria-label="Map layers" data-test="fab-layers" @click="router.push('/layers')">
            <span class="fab"><MdiIcon name="layers-outline" /></span><span class="fab-label">Layers</span>
          </button>
          <button
            v-show="fabOn('locate')"
            class="fab-item"
            data-test="fab-locate"
            :aria-label="follow && me ? 'My location: following you' : 'My location'"
            :aria-pressed="!!(follow && me)"
            @click="onLocatePress"
          >
            <!-- green while it follows you; not before there's a fix (a new install starts following, location may be off) -->
            <span class="fab" :class="{ active: follow && me }">
              <MdiIcon :name="me ? 'crosshairs-gps' : 'crosshairs'" :color="follow && me ? '#fff' : undefined" />
            </span>
            <span class="fab-label">My location</span>
          </button>
          <button v-show="fabOn('mark')" class="fab-item" aria-label="Mark spot: where you stand or at the + on the map" data-test="fab-mark" @click="markSpot">
            <span class="fab"><MdiIcon name="map-marker-plus" /></span><span class="fab-label">Mark spot</span>
          </button>
          <button
            v-show="fabOn('scent')"
            class="fab-item"
            aria-label="Scent cone"
            data-test="fab-scent"
            @click="mapBus.setScentCone(mapBus.scentCone ? null : { origin: 'user' })"
          >
            <span class="fab" :class="{ active: !!mapBus.scentCone }"><MdiIcon name="weather-windy" :color="mapBus.scentCone ? '#fff' : undefined" /></span>
            <span class="fab-label">Scent cone</span>
          </button>
          <CompassRose
            v-show="fabOn('compass')"
            :bearing="mapBearing"
            :size="46"
            :label="compass.label"
            :aria="compass.aria"
            data-test="fab-compass"
            @press="onCompassPress"
          />
          <!-- a short phone with a card open: the buttons that don't fit above it, in a list (first one's icon + count) -->
          <button v-if="tools.first" class="fab-item" :aria-label="tools.aria" data-test="fab-tools" @click="onFabTools">
            <span class="fab tools">
              <MdiIcon :name="fabIcon(tools.first)" :size="tools.extra ? 20 : 22" />
              <span v-if="tools.extra" class="tools-count" aria-hidden="true">+{{ tools.extra }}</span>
            </span>
            <span class="fab-label">Map tools</span>
          </button>
        </div>

        <!-- bottom -->
        <div ref="bottomEl" class="bottom" data-toast-anchor :style="cardRoom ? { '--card-room': `${cardRoom}px` } : undefined">
          <!-- the map moved away from the selected spot: one tap flies back to it (sits just above the card, at the
               left, clear of the map buttons on the right; out of the layout, so nothing moves when it shows) -->
          <button v-if="spotReturnShown" class="recenter spot-return" data-test="spot-return" data-toast-anchor :aria-label="`${returnLabel(previewName(selectedSpot!.id, selectedSpot!.name))}: center the map on it`" @click="returnToSpot">
            <MdiIcon name="map-marker-radius-outline" :size="18" color="#fff" />
            <span class="spot-return-name">{{ returnLabel(previewName(selectedSpot!.id, selectedSpot!.name)) }}</span>
          </button>
          <!-- the spot chooser and the selected spot's card come first: a parcel or search pin card only without them -->
          <div v-if="choosing && mapBus.mode === 'browse' && !navigating" class="card-slot">
            <SpotChooser :rows="choosing" @pick="chooseSpot" @cancel="choosing = null" />
          </div>
          <div v-else-if="selectedSpot && mapBus.mode === 'browse' && !navigating" class="card-slot">
            <SpotCard
              :spot="selectedSpot"
              @close="mapBus.selectSpot(null)"
              @measure="measureFromSpot(selectedSpot)"
              @adjust="liftForAdjust"
              @saved="reloadMarkups"
            />
          </div>
          <div v-else-if="mapBus.selectedKey && mapBus.mode === 'browse' && !navigating" class="card-slot">
            <ParcelCard :feature-key="mapBus.selectedKey" :at="mapBus.selectedAt" @close="mapBus.select(null)" @measure="measureFromLand" />
          </div>
          <div v-else-if="mapBus.searchPin && !mapBus.selectedKey && mapBus.mode === 'browse' && !navigating" class="card-slot">
            <SearchPinCard :pin="mapBus.searchPin" @land="pinLandKey = $event" @close="mapBus.setSearchPin(null)" @measure="measureFromLand" />
          </div>
          <div v-else-if="welcome && mapBus.mode === 'browse' && !navigating" class="card-slot">
            <WelcomeCard :located="!!me" :denied="meStatus === 'denied'" @locate="welcomeLocate" @done="welcomeDone" />
          </div>

          <div v-if="mapBus.mode === 'measure'" class="measure">
            <div class="measure-text">{{ measureText }}</div>
            <div v-if="measureEnds" class="measure-ends">{{ measureEnds }}</div>
            <div v-if="saveName !== null" class="measure-save">
              <input v-model="saveName" class="ch-input" :placeholder="measurePoly ? 'Name this area' : 'Name this line'" data-test="measure-name" autofocus />
              <button class="mini" @click="saveMeasure">Save</button>
            </div>
            <div v-if="saveName === null" class="measure-kind" role="radiogroup" aria-label="Measure">
              <button class="seg" role="radio" data-test="measure-line" :aria-checked="!measurePoly" :class="{ on: !measurePoly }" @click="measurePoly = false">
                <MdiIcon name="vector-line" :size="16" color="#fff" />Line
              </button>
              <button class="seg" role="radio" data-test="measure-area" :aria-checked="measurePoly" :class="{ on: measurePoly }" @click="measurePoly = true">
                <MdiIcon name="vector-polygon" :size="16" color="#fff" />Area
              </button>
            </div>
            <div v-if="saveName === null" class="measure-btns">
              <button class="mini" aria-label="From a spot: add one of your spots, or where you stand, as the next point" data-test="measure-from-spot" @click="measureFromList"><MdiIcon name="map-marker-outline" :size="16" color="#fff" />From a spot</button>
              <button class="mini" @click="measurePts = measurePts.slice(0, -1)"><MdiIcon name="undo" :size="16" color="#fff" />Undo</button>
              <button class="mini" @click="measurePts.length >= 2 && (saveName = '')">
                <MdiIcon name="content-save-outline" :size="16" color="#fff" />Save
              </button>
              <button class="mini" @click="endMeasure"><MdiIcon name="check" :size="16" color="#fff" />Done</button>
            </div>
          </div>

          <button v-if="navigating && !follow" class="recenter" @click="recenter">
            <MdiIcon name="navigation" :size="20" color="#fff" />Re-center
          </button>
          <NavControls
            v-if="navigating"
            :target="mapBus.navTarget!"
            :following="follow"
            :facing="settings.navOrientation === 'facing'"
            @follow="onLocatePress"
            @orientation="toggleOrientation"
            @mode="changeTravelMode"
            @end="endNavigation"
          />

          <MapToolbar v-if="mapBus.mode === 'browse' && !navigating" :recording="!!tracking.activeId" @record="toggleRecord" @measure="(mapBus.select(null), mapBus.setMode('measure'))" />
        </div>

        <AreaSelectPanel v-if="mapBus.mode === 'selectArea'" @done="(mapBus.setMode('browse'), router.push('/downloads'))" />
      </div>
    </ion-content>
  </ion-page>
</template>

<style scoped>
.wrap {
  position: absolute;
  inset: 0;
  background: #ddd;
}
.map {
  position: absolute;
  inset: 0;
  /* the map and everything on it (the selected pin is raised inside it) stay under the buttons, pills and card */
  z-index: 0;
}
.frame {
  position: absolute;
  left: 6px;
  right: 6px;
  top: calc(env(safe-area-inset-top, 0px) + 8px);
  bottom: 6px;
  border: 3px solid #ffeb3b;
  border-radius: 6px;
  pointer-events: none;
}
.top {
  position: absolute;
  z-index: 3;
  left: 12px;
  right: 12px;
  top: calc(env(safe-area-inset-top, 0px) + 8px);
  display: flex;
  flex-direction: column;
  gap: 8px;
  align-items: flex-start;
  pointer-events: none;
}
.top > * {
  pointer-events: auto;
}
.search {
  align-self: stretch;
  display: flex;
  align-items: center;
  gap: 8px;
  background: var(--ch-card);
  border: 0;
  border-radius: 12px;
  padding: 12px 14px;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.25);
  color: var(--ch-sub);
  font-size: 15px;
  font-family: inherit;
}
.pill {
  display: flex;
  gap: 6px;
  align-items: center;
  border: 0;
  border-radius: 10px;
  min-height: 44px;
  padding: 5px 12px;
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  font-family: inherit;
}
.coord {
  background: var(--ch-dark);
  font-size: 15px;
  font-weight: 500;
  padding: 7px 12px;
  border-radius: 10px;
  font-variant-numeric: tabular-nums;
}
/* the coordinates and, beside them, how much to trust your GPS position */
.coord {
  min-height: 44px;
  text-align: left;
}
/* your own position: the blue of your dot */
.coord.me {
  background: #1557b0;
}
.coord-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.15;
  font-size: 14px;
}
/* a small phone (320 px): a little tighter, so degrees-minutes-seconds and Share still fit on one line above the
   map buttons */
@media (max-width: 359px) {
  .coord {
    padding: 7px 10px;
  }
  .coord-text {
    font-size: 13px;
  }
  .coord-share {
    gap: 3px;
    margin-left: 4px;
    padding: 4px 8px;
    font-size: 12px;
  }
}
/* inside the pill, on its right: what a tap does */
.coord-share {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
  margin-left: 6px;
  padding: 5px 10px;
  border-radius: 14px;
  background: #fff;
  color: #1b1b1b;
  font-size: 13px;
  font-weight: 700;
}
.coord-cap {
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  opacity: 0.85;
}
.center-mark {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 28px;
  height: 28px;
  margin: -14px 0 0 -14px;
  pointer-events: none;
  z-index: 2;
  filter: drop-shadow(0 0 1.5px #fff) drop-shadow(0 0 1.5px #fff);
}
/* a spot is selected: the + steps back, so the selected pin and its card are what stands out */
.center-mark.quiet {
  opacity: 0.4;
}
/* only the GPS pill's box: no gap or row of its own while it's hidden. On its own row it stays left of the map
   buttons (the screen less the side margins, a round button and a gap): a long "GPS weak …" wraps instead */
.gps-slot {
  display: flex;
  max-width: calc(100vw - 90px);
}
.gps-slot:empty {
  display: none;
}
.coord-row {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}
/* a short phone editing or moving a spot: the map center and GPS pills step aside, so the spot and its cone show in
   the clear map between the search bar and the card (the card's Move has its own My location ±accuracy) */
@media (max-height: 700px) {
  .spot-editing .coord-row {
    display: none;
  }
}
.rec {
  background: var(--ch-accent);
}
/* no signal: tap for the downloaded areas */
.offline {
  background: #455a64;
  gap: 6px;
}
.rec-dot {
  width: 8px;
  height: 8px;
  border-radius: 4px;
  background: #fff;
}
.wind {
  background: #b71c1c;
}
/* the wind label and its X: two buttons side by side, joined */
.wind-row {
  display: flex;
  max-width: calc(100% - 52px); /* clear of the map buttons on the right */
  gap: 2px;
}
.wind-main {
  min-width: 0;
  padding: 5px 10px;
  border-radius: 10px 0 0 10px;
  text-align: left;
}
.wind-close {
  flex: none;
  width: 44px;
  justify-content: center;
  padding: 0;
  border-radius: 0 10px 10px 0;
}
.wind-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.2;
}
/* the wind and the scent's way always show whole (they wrap if they must); a long spot name is cut short */
.wind-from {
  display: flex;
  flex-wrap: wrap;
  column-gap: 4px;
}
.wind-from-name {
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wind-asof {
  white-space: nowrap;
  font-weight: 700;
}
.wind-asof::before {
  content: '· ';
}
/* a narrow phone: just "as of 6:42 AM", on the same line as "From: …" (a long spot name is cut short instead), so the
   label keeps its height and stays clear of the map buttons' labels */
@media (max-width: 360px) {
  .wind-asof-word {
    display: none;
  }
  .wind-from {
    flex-wrap: nowrap;
  }
  .wind-asof {
    flex: none;
  }
}
.wind-from {
  font-size: 12px;
  font-weight: 500;
  opacity: 0.9;
}
.hint {
  background: var(--ch-float);
  font-size: 12px;
  border-radius: 8px;
  padding: 5px 10px;
}
.spin {
  width: 13px;
  height: 13px;
  border-radius: 50%;
  border: 2px solid #fff;
  border-right-color: transparent;
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
.fabs {
  position: absolute;
  z-index: 3; /* above the map, its markers and cones, and the + on the map center */
  right: 12px;
  top: calc(env(safe-area-inset-top, 0px) + 110px);
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
}
.fab {
  width: 46px;
  height: 46px;
  border-radius: 23px;
  border: 0;
  background: var(--ch-card);
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.25);
  color: var(--ch-ink);
}
.fab.active {
  background: var(--ch-brand);
}
.fab.tools {
  flex-direction: column;
  gap: 0;
  line-height: 1;
}
.tools-count {
  font-size: 12px;
  font-weight: 800;
}
.fab-item {
  display: flex;
  flex-direction: column;
  /* labels line up with the circles' right edge: a long one ("Turns with me") grows to the left, never off screen */
  align-items: flex-end;
  gap: 2px;
  min-width: 46px;
  padding: 0;
  border: 0;
  background: none;
  font-family: inherit;
}
.fab-label {
  font-size: 11px;
  font-weight: 700;
  line-height: 14px;
  padding: 0 5px;
  border-radius: 7px;
  color: #fff;
  background: rgba(0, 0, 0, 0.6);
  white-space: nowrap;
}
.nav-layers {
  align-self: flex-end;
}
.recenter {
  margin: 0 auto 10px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 22px;
  border: 0;
  border-radius: 24px;
  background: #1e88e5;
  color: #fff;
  font-size: 16px;
  font-weight: 700;
  font-family: inherit;
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.3);
}
/* "Back to Ridge stand": just above the card (or the toolbar), at the left, the width of the map clear of the
   map buttons at most; out of the layout, so the card, the buttons and the labels don't move when it shows */
.spot-return {
  position: absolute;
  left: 10px;
  bottom: 100%;
  max-width: calc(100% - 92px);
  margin: 0 0 8px;
  padding: 8px 14px;
  gap: 6px;
  font-size: 14px;
  pointer-events: auto;
}
.spot-return-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bottom {
  position: absolute;
  z-index: 3; /* above MapLibre's scale bar / attribution */
  left: 0;
  right: 0;
  bottom: 0;
  padding-bottom: calc(env(safe-area-inset-bottom, 0px) + 8px);
  pointer-events: none;
}
.bottom > * {
  pointer-events: auto;
}
.card-slot {
  margin-bottom: 10px;
  pointer-events: none;
}
/* a card (spot, parcel, "Which spot?", search pin) is never taller than the room left under the map buttons
   (--card-room, see fitControls): it scrolls inside, so nothing in it runs behind the toolbar */
.card-slot > * {
  max-height: var(--card-room, 70vh);
  box-sizing: border-box;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.measure {
  background: var(--ch-dark);
  margin: 0 10px;
  border-radius: 16px;
  padding: 12px;
}
.measure-ends {
  color: #fff;
  opacity: 0.85;
  font-size: 13px;
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.measure-text {
  color: #fff;
  font-size: 18px;
  font-weight: 700;
  text-align: center;
}
.measure-btns {
  display: flex;
  justify-content: space-between;
  margin-top: 10px;
  gap: 6px;
}
/* Line or Area: a two-way switch that shows both choices, so it's clear which one is on. */
.measure-kind {
  display: flex;
  margin-top: 10px;
  border-radius: 10px;
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.35);
}
.measure-kind .seg {
  flex: 1;
  min-height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  background: transparent;
  border: 0;
  color: #fff;
  font-weight: 600;
  font-size: 14px;
}
.measure-kind .seg.on {
  background: var(--ch-brand);
}
.measure-save {
  display: flex;
  gap: 8px;
  margin-top: 8px;
}
.mini {
  display: flex;
  align-items: center;
  gap: 4px;
  background: rgba(255, 255, 255, 0.15);
  border: 0;
  border-radius: 8px;
  padding: 8px 10px;
  color: #fff;
  font-weight: 600;
  font-size: 13px;
  font-family: inherit;
}
/* five buttons: icon over label, sharing the width, so they fit a narrow phone */
.measure-btns .mini {
  flex: 1 1 0;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
  padding: 6px 2px;
  font-size: 12px;
}
/* the scale bar and the map credits: just above the toolbar or panel at the bottom (measureControls), never behind it */
.map :deep(.maplibregl-ctrl-bottom-left),
.map :deep(.maplibregl-ctrl-bottom-right) {
  bottom: var(--ctrl-bottom, calc(env(safe-area-inset-bottom, 0px) + 84px));
}
.card-open .map :deep(.maplibregl-ctrl-bottom-left),
.card-open .map :deep(.maplibregl-ctrl-bottom-right) {
  visibility: hidden;
}
</style>
