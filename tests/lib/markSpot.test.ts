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
    expect(map).toContain("else if (pick === 'mark') void markSpot();");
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
  test('the coordinate pill (A6): a pin, not a +, and a white Share chip inside the one button', () => {
    expect(map).toContain(`<MdiIcon :name="coordSrc === 'me' ? 'crosshairs-gps' : 'map-marker'" :size="18" color="#fff" />`);
    expect(map).toMatch(/<span class="coord-share" aria-hidden="true" data-test="coord-share">\s*<MdiIcon name="share-variant"[^>]*\/>Share\s*<\/span>\s*<\/button>/);
    // the GPS pill drops to its own row when the coordinates and Share fill the width
    expect(map).toMatch(/\.coord-row \{[^}]*flex-wrap: wrap;/);
    // labels move off the pills when one changes size without the top bar changing height ("No GPS fix" → "GPS good …")
    expect(map).toContain('<div class="gps-slot"><GpsMeter /></div>');
    expect(map).toContain("wrap?.querySelector('.coord'), wrap?.querySelector('.gps-slot')]) if (el) overlayWatch.observe(el);");
    expect(map).toMatch(/\.gps-slot:empty \{\s*display: none;/);
  });
  test('Measure (A21): "From a spot", the same list of your spots and you', () => {
    expect(map).toContain('/>From a spot</button>');
    expect(map).not.toMatch(/\/>Spot<\/button>/);
    expect(map).toContain("choose('Next point: one of your spots, or you', opts)");
  });
});
