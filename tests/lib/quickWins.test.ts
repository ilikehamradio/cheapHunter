// Small plain-words fixes from the usability review, checked in the source so they don't drift back.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const src = (p: string) => readFileSync(p, 'utf8');

describe('Scent cone length chips', () => {
  it('show round yards (~200, ~400, ~900), not 219 / 437 / 875', () => {
    const more = src('src/views/MorePage.vue');
    expect(more).toMatch(/Math\.round\(\(m \* 1\.094\) \/ 100\) \* 100/);
    expect([200, 400, 800].map((m) => Math.round((m * 1.094) / 100) * 100)).toEqual([200, 400, 900]);
  });
});

describe('Measure bar', () => {
  const map = src('src/views/MapPage.vue');
  it('has a Line / Area switch showing both choices, not a toggle that names the current mode', () => {
    expect(map).toMatch(/data-test="measure-line"[^>]*:aria-checked="!measurePoly"/);
    expect(map).toMatch(/data-test="measure-area"[^>]*:aria-checked="measurePoly"/);
    expect(map).not.toMatch(/measurePoly \? 'Area' : 'Distance'/);
  });
  it('asks to name a line as a line', () => {
    expect(map).toContain(":placeholder=\"measurePoly ? 'Name this area' : 'Name this line'\"");
  });
});

describe('Search screen', () => {
  it('says what you can type before you type anything', () => {
    const page = src('src/views/SearchPage.vue');
    expect(page).toMatch(/v-if="!q\.trim\(\)"[^>]*data-test="search-hint"/);
    expect(page).toContain('a parcel ID, one of your spots, or coordinates');
  });
});

describe('Plain words for jargon', () => {
  it('names PAD-US designation codes (NF is National Forest) and keeps unknown codes as they came', async () => {
    const { designationName } = await import('../../src/lib/publicLand');
    expect(designationName('NF')).toBe('National Forest');
    expect(designationName('nwr')).toBe('National Wildlife Refuge');
    expect(designationName('SCA')).toBe('State Conservation Area');
    expect(designationName('XYZ')).toBe('XYZ');
    const page = src('src/views/ParcelPage.vue');
    expect(page).toContain('label="Type of land" :value="designationName(f.legal)"');
    expect(src('src/views/LayersPage.vue')).toContain("'Public land', 'Federal, state, local & conservation land (USGS PAD-US data)'");
  });
  it('explains solunar majors and minors and the day stars on the Weather screen', () => {
    const page = src('src/views/ConditionsPage.vue');
    expect(page).toMatch(/data-test="solunar-explain"[\s\S]*major, about 2 hours[\s\S]*minor, about 1 hour/);
    expect(page).toMatch(/data-test="stars-explain">Stars \(1 to 5\)/);
  });
});

describe('Layers: parcel fill', () => {
  it('names the fill choices in words', () => {
    const page = src('src/views/LayersPage.vue');
    expect(page).toContain("{ 0: 'Lines only', 0.1: 'Light', 0.2: 'Medium', 0.35: 'Dark' }");
    expect(page).toContain('Fill inside property lines');
  });
});

describe('Round map buttons', () => {
  const map = src('src/views/MapPage.vue');
  it('each has a visible label under it', () => {
    for (const l of ['Layers', 'Mark spot', 'Scent cone']) expect(map).toContain(`<span class="fab-label">${l}</span>`);
    expect(map).toContain('<span class="fab-label">My location</span>');
    expect(map).toMatch(/:label="compass\.label"/);
  });
  it('My location does one thing: no hidden mode cycle, no heading-up label', () => {
    expect(map).not.toContain('Heading up');
    expect(map).not.toContain('headingUpOn');
    expect(map).toMatch(/if \(follow\.value\) return void map\.value\?\.easeTo\(\{ center: me\.value\.coord/);
  });
  it('the compass always shows on the map, and More lists it in words', () => {
    expect(map).toContain("const fabIds = computed<FabId[]>(() => ['layers', 'locate', 'mark', 'scent', 'compass']);");
    expect(map).toContain('compass: `Compass: ${compass.value.label}`');
    expect(map).toContain("else if (pick === 'compass') void onCompassPress();");
  });
});

describe('Spot type grid (A7)', () => {
  it('three across, 28 px icons, 14 px labels that wrap with a normal line height: no ellipsis, no clipped letters', () => {
    const page = src('src/views/WaypointPage.vue');
    // 30% leaves room for three and never four; 8ch drops to two only when large text needs the width
    expect(page).toMatch(/\.grid \{\s*display: grid;\s*grid-template-columns: repeat\(auto-fit, minmax\(max\(30%, 8ch\), 1fr\)\);/);
    expect(page).toMatch(/\.cell \{\s*min-height: 70px;[^}]*font-size: 14px;\s*line-height: 1\.25;/);
    const span = page.match(/\.cell span \{[^}]*\}/)![0];
    expect(span).not.toMatch(/nowrap|ellipsis|overflow: hidden/);
    expect(page).toContain(':size="28"');
  });
});

describe('Show on map with the app reopened on another screen (A29)', () => {
  it('a fly request made before the map existed waits for the map to load, then is carried out', () => {
    const map = src('src/views/MapPage.vue');
    expect(map).toMatch(/if \(mapBus\.flyTarget\) pendingFly = mapBus\.flyTarget;\s*m\.on\('load', \(\) => \{[^}]*if \(pendingFly\) fly\(pendingFly\);/);
    expect(map).toMatch(/if \(!m\.getContainer\(\)\.clientWidth \|\| !ready\.value\) \{\s*pendingFly = t;/);
  });
});

describe('Mark spot with location refused (A26)', () => {
  it('offers to mark the spot at the + instead', () => {
    const map = src('src/views/MapPage.vue');
    expect(map).toContain("confirmDialog('Location not available', msg, 'Mark at the + instead')");
    expect(map).toMatch(/if \(!me\.value\) return locationUnavailable\(true\);\s*openNewWaypoint/);
  });
});
