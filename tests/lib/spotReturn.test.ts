/**
 * "Back to <spot>": with a spot picked, moving the map away from it shows a button that flies back to it; it hides
 * once the spot is back in the middle, or no spot is picked. Demo data only.
 */
import { readFileSync } from 'node:fs';
import { capFocusZoom } from '../../src/lib/basemaps';
import type { ScreenArea } from '../../src/lib/scentCone';
import { mapBus } from '../../src/lib/mapBus';
import { spotBackHandler, mapTapClosesSpot } from '../../src/composables/spotSelection';
import { CENTER_MARGIN, coneStartMovesMap, openingEndsFollow, RETURN_ZOOM, returnLabel, returnZoom, spotOffCenter } from '../../src/lib/spotReturn';

/** A 360 x 700 phone: below the pills (top 130), left of the map buttons (right 290), above the card (bottom 470). */
const AREA: ScreenArea = { left: 0, top: 130, right: 290, bottom: 470 };

describe('spotOffCenter', () => {
  test('in the middle of the clear map: centered (no button)', () => {
    expect(spotOffCenter([145, 300], AREA)).toBe(false);
    expect(spotOffCenter([AREA.right * (1 - CENTER_MARGIN), 300], AREA)).toBe(false); // the edge of the middle
  });
  test('panned toward an edge, under the card, the buttons or the pills, or off screen: the button shows', () => {
    expect(spotOffCenter([20, 300], AREA)).toBe(true);
    expect(spotOffCenter([145, 140], AREA)).toBe(true); // just under the pills
    expect(spotOffCenter([145, 560], AREA)).toBe(true); // under the card
    expect(spotOffCenter([330, 300], AREA)).toBe(true); // under the map buttons
    expect(spotOffCenter([-400, 2000], AREA)).toBe(true); // off screen
  });
  test('a hidden (0 x 0) map or a bad point: never shows', () => {
    expect(spotOffCenter([10, 10], { left: 0, top: 0, right: 0, bottom: 0 })).toBe(false);
    expect(spotOffCenter([NaN, 10], AREA)).toBe(false);
  });
});

describe('returnZoom', () => {
  const cap = (z: number, cur: number) => capFocusZoom(z, 'usgs-topo', cur);
  test('zoomed far out: back in to see the spot (its cone when it has a facing, else the list zoom)', () => {
    expect(returnZoom(10, 16.5, cap)).toBe(cap(16.5, 10));
    expect(returnZoom(10, null, cap)).toBe(RETURN_ZOOM);
  });
  test('zoomed in closer yourself: stays as close', () => {
    expect(returnZoom(18.5, 16, cap)).toBe(18.5);
  });
  test('no closer than the basemap has detail for', () => {
    expect(returnZoom(8, 30, cap)).toBeLessThan(30);
  });
});

test('returnLabel names the spot (a blank name still reads)', () => {
  expect(returnLabel('Ridge stand')).toBe('Back to Ridge stand');
  expect(returnLabel('  ')).toBe('Back to your spot');
});

describe('MapPage wiring', () => {
  const src = readFileSync('src/views/MapPage.vue', 'utf8');
  test('shows only after you move the map (or it follows you), not after the app\'s own glides', () => {
    expect(src).toMatch(/m\.on\('movestart', \(e\) => \{\s*if \(\(e as any\)\.originalEvent && selectedSpot\.value\) movedFromSpot = true;/);
    expect(src).toMatch(/watch\(follow, \(on\) => \{\s*if \(on && selectedSpot\.value\) movedFromSpot = true;/);
    expect(src).toContain("m.on('moveend', checkSpotAway);");
    expect(src).toMatch(/if \(!m \|\| !w \|\| !movedFromSpot \|\| !ready\.value \|\| !m\.getContainer\(\)\.clientWidth\) return void \(spotAway\.value = false\);/);
  });
  test('hidden when the spot is deselected or another is picked, while moving a spot, navigating or choosing', () => {
    expect(src).toMatch(/watch\(\(\) => mapBus\.selectedSpot, \(id, was\) => \{\s*movedFromSpot = false;\s*spotAway\.value = false;/);
    expect(src).toContain("spotAway.value && !!selectedSpot.value && mapBus.mode === 'browse' && !navigating.value && !choosing.value && !spotAdjust.editing?.moving");
  });
  test('one tap: stops following, flies back into the middle of the clear map, then shows a scent cone whole', () => {
    const fn = src.slice(src.indexOf('function returnToSpot()'), src.indexOf('// ---------- location ----------'));
    expect(fn).toContain('setFollow(false);');
    expect(fn).toMatch(/m\.flyTo\(\{\s*center: \[w\.lon, w\.lat\], zoom, duration: 800,/);
    expect(fn).toContain("if (mapBus.scentCone) m.once('moveend', () => requestAnimationFrame(showCone));");
  });
  test('the button sits above the card at the left, out of the layout and clear of the map buttons', () => {
    expect(src).toMatch(/<button v-if="spotReturnShown" class="recenter spot-return" data-test="spot-return" data-toast-anchor/);
    expect(src).toMatch(/\.spot-return \{[^}]*position: absolute;[^}]*bottom: 100%;[^}]*max-width: calc\(100% - 92px\);/);
    // not counted as a panel under the map buttons: they don't jump into Map tools when it shows
    expect(src).toContain('slot?.getBoundingClientRect().bottom ?? b.getBoundingClientRect().top');
    expect(src).toContain("!el.classList.contains('spot-return')");
  });
});

/**
 * Opening a spot and closing it again leaves the map where it is: no fly back to your GPS position (user report: "If I
 * go to a spot, and then click close, the map should stay put"). Following you ends when a spot opens and only My
 * location turns it on again.
 */
describe('closing a spot leaves the map where it is', () => {
  const src = readFileSync('src/views/MapPage.vue', 'utf8');
  beforeEach(() => mapBus.reset());

  /** Every way a spot opens, as the selection change it makes (null: none was open). */
  const OPENS: [string, string | null, string][] = [
    ['a tap on its marker', null, 'demo-stand'],
    ['"Which spot?" (stacked markers)', null, 'demo-camera-2'],
    ['the Spots list or search ("Show on map")', null, 'demo-stand'],
    ['the spot page\'s Show on map, or a linked camera', null, 'demo-camera'],
    ['another spot while one is open', 'demo-stand', 'demo-camera'],
  ];
  test.each(OPENS)('opening it (%s) ends following you', (_how, was, id) => {
    expect(openingEndsFollow(id, was, false)).toBe(true);
  });
  test('closing it, or tapping the open one again ("Back to <spot>" keeps it open): following is left as it is', () => {
    expect(openingEndsFollow(null, 'demo-stand', false)).toBe(false); // ✕, Android back, a tap on the map
    expect(openingEndsFollow('demo-stand', 'demo-stand', false)).toBe(false);
  });
  test('while navigating, the map keeps following you', () => {
    expect(openingEndsFollow('demo-stand', null, true)).toBe(false);
  });

  test('closing it moves no scent cone into view: the cone goes back to you (or the map center) where it is', () => {
    expect(coneStartMovesMap('me', 'spot:demo-stand')).toBe(false);
    expect(coneStartMovesMap('center', 'spot:demo-stand')).toBe(false);
    expect(coneStartMovesMap('at:-84.86,36.08', 'spot:demo-stand')).toBe(false);
  });
  test('selecting or switching spots preserves zoom while explicitly enabling the cone fits it', () => {
    expect(coneStartMovesMap('spot:demo-stand', 'me')).toBe(false);
    expect(coneStartMovesMap('spot:demo-stand', null)).toBe(true);
    expect(coneStartMovesMap('spot:demo-camera', 'spot:demo-stand')).toBe(false);
    expect(coneStartMovesMap('me', null)).toBe(true);
    expect(coneStartMovesMap('me', undefined)).toBe(true);
    expect(coneStartMovesMap(null, 'spot:demo-stand')).toBe(false);
  });

  test.each([
    ['the card\'s ✕', () => mapBus.selectSpot(null)],
    ['a tap on the map', () => expect(mapTapClosesSpot()).toBe(true)],
    ['Android back', () => spotBackHandler(() => true)(() => { throw new Error('went past the spot'); })],
  ])('%s closes the spot and asks the map to fly nowhere', (_how, close) => {
    // opened from the Spots list: one fly request, with the spot selected
    mapBus.flyTo({ center: [-84.86225, 36.08135], zoom: 16, spotId: 'demo-stand' });
    const asked = mapBus.flyTarget;
    close();
    expect(mapBus.selectedSpot).toBeNull();
    expect(mapBus.flyTarget).toBe(asked); // no new fly (the map flies only on a new request)
  });

  test('MapPage: opening a spot ends following; nothing on closing turns it back on', () => {
    expect(src).toMatch(/watch\(\(\) => mapBus\.selectedSpot, \(id, was\) => \{[\s\S]*?if \(openingEndsFollow\(id, was, navigating\.value\)\) setFollow\(false\);\s*\}\);/);
    // following comes back only from My location, the compass's "Turns with me", navigation (start, Re-center) and
    // the launch (the app was left following you)
    const starts = [...src.matchAll(/\n(?:async )?function (\w+)|\n {2}\/\/ (start the way the app was left)|\n\/\/ (navigation started)/g)];
    const ons = [...src.matchAll(/setFollow\(true\)/g)].map((m) => {
      const s = starts.filter((f) => f.index! < m.index!).pop()!;
      return s[1] ?? s[2] ?? s[3];
    });
    expect(ons.length).toBeGreaterThan(0);
    for (const f of ons) expect(['onLocatePress', 'onCompassPress', 'recenter', 'start the way the app was left', 'navigation started']).toContain(f);
    const closeHandlers = src.slice(src.indexOf('@close="mapBus.selectSpot(null)"') - 200, src.indexOf('@close="mapBus.selectSpot(null)"') + 40);
    expect(closeHandlers).not.toContain('setFollow');
  });
  test('MapPage: the cone watch skips bringing it into view when a spot closed', () => {
    expect(src).toMatch(/watch\(\[\(\) => !!coneFeature\.value, coneStart\], \(\[drawn, key\], old\) => \{\s*if \(!key\) coneShownFor = null;[\s\S]*?if \(key && !coneStartMovesMap\(key, old\?\.\[1\]\)\) coneShownFor = key;\s*if \(!drawn \|\| !key \|\| key === coneShownFor\) return;/);
  });
  test('MapPage: the launch\'s late GPS fix leaves the map alone once a spot was opened', () => {
    expect(src).toMatch(/if \(id\) spotOpened = true;/);
    expect(src).toContain('userMoved: () => userMovedMap || follow.value || !!mapBus.flyTarget || spotOpened,');
  });
});
