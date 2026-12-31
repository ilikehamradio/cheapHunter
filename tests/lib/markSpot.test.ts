// Mark spot asks where the spot goes unless the map follows you (A2); the coordinate pill shows its menu (A6);
// Measure's "From a spot" (A21). Pure rules here, plus the wiring in MapPage.
import { readFileSync } from 'node:fs';
import { MARK_HEADER, MARK_TIP, markSpotSheet } from '../../src/lib/markSpot';

const src = (p: string) => readFileSync(p, 'utf8');

describe('markSpotSheet (A2)', () => {
  test('following you with a fix: no question, the spot goes where you stand', () => {
    expect(markSpotSheet({ following: true, haveFix: true, within: '16 ft', denied: false })).toBeNull();
  });
  test('map moved off you: "Where I\'m standing" (with how close) or "At the + on the map", and the press-and-hold tip', () => {
    const s = markSpotSheet({ following: false, haveFix: true, within: '16 ft', denied: false })!;
    expect(s.header).toBe(MARK_HEADER);
    expect(s.header).toBe('Where should the spot go?');
    expect(s.subHeader).toBe(MARK_TIP);
    expect(s.subHeader).toMatch(/press and hold/);
    expect(s.options.map((o) => [o.value, o.text, o.sub])).toEqual([
      ['me', "Where I'm standing", 'The blue dot · within 16 ft'],
      ['center', 'At the + on the map', 'Move the map so the + is on the place'],
    ]);
    expect(markSpotSheet({ following: false, haveFix: true, within: null, denied: false })!.options[0].sub).toBe('The blue dot');
  });
  test('no fix (even while following): still asks, so the + is always a way to mark', () => {
    expect(markSpotSheet({ following: true, haveFix: false, within: null, denied: false })!.options[0].sub).toBe('Waiting for a GPS fix');
    expect(markSpotSheet({ following: false, haveFix: false, within: null, denied: true })!.options[0].sub).toBe('Location is off for Cheap Hunter');
  });
});

describe('MapPage wiring', () => {
  const map = src('src/views/MapPage.vue');
  test('the Mark spot button and its Map tools row both ask (markSpot), with the tip under the header', () => {
    expect(map).toContain('data-test="fab-mark" @click="markSpot"');
    expect(map).toContain("<MapPanel v-model=");
    expect(map).toContain('const pick = await choose(sheet.header, sheet.options, { subHeader: sheet.subHeader });');
    // the + is read at the tap, not after the sheet closes
    expect(map).toMatch(/const \[lon, lat\] = mapBus\.center;\s*const pick = await choose\(sheet\.header/);
    expect(map).toContain("if (pick === 'center') return openNewWaypoint(lon, lat);");
  });
  test('choice sheets can show a second line under a row (pre-line), and a gray tip', () => {
    const d = src('src/composables/dialogs.ts');
    expect(d).toContain('text: o.sub ? `${o.text}\\n${o.sub}` : o.text');
    expect(d).toContain('subHeader: opts.subHeader');
    expect(src('src/theme/app.css')).toMatch(/ion-action-sheet\.ch-sheet-2line \.action-sheet-button \{\s*white-space: pre-line;/);
  });
  test('full-width search and the GPS and Share controls stay on the map outside overflow', () => {
    expect(map).toMatch(/\.search \{[^}]*width: 100%;/);
    const top = map.slice(map.indexOf('<button class="search"'), map.indexOf('<MapPanel'));
    expect(top).toMatch(/<div class="coord" :class="coordSrc">\s*<GpsMeter embedded \/>\s*<button[\s\S]*data-test="coord-pill"[\s\S]*pillText[\s\S]*data-test="coord-share"/);
    expect(map).not.toContain('gps-slot');
  });
  test('Measure (A21): "From a spot", the same list of your spots and you', () => {
    expect(map).toContain('/>From a spot</button>');
    expect(map).not.toMatch(/\/>Spot<\/button>/);
    expect(map).toContain("choose('Next point: one of your spots, or you', opts)");
  });
});
