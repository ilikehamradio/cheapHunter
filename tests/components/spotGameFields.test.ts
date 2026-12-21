import { mount } from '@vue/test-utils';
import { defineComponent, h, ref } from 'vue';
import SpotGameFields from '../../src/components/SpotGameFields.vue';
import { NO_GAME, takenDate, type GameFields } from '../../src/lib/game';
import { setSettings } from '../../src/lib/settings';

/** The editor's way of using it: the spot's fields, patched on every update. */
function host(icon: string, start: Partial<GameFields> = {}, created?: number) {
  const value = ref<GameFields>({ ...NO_GAME, ...start });
  const type = ref(icon);
  const Host = defineComponent(() => () =>
    h(SpotGameFields, { icon: type.value, value: value.value, created, onUpdate: (p: Partial<GameFields>) => (value.value = { ...value.value, ...p }) }),
  );
  return { w: mount(Host), value, type };
}
const chip = (w: ReturnType<typeof mount>, label: string, scope = '') =>
  w.findAll(`${scope} .chip`).find((b) => b.text() === label);

beforeEach(() => setSettings({ units: 'imperial' }));

test('nothing shows for spot types other than Harvest and Sighting', () => {
  for (const icon of ['stand', 'camera', 'pin', 'turkey']) expect(host(icon).w.text()).toBe('');
});

test('a sighting has game and subtype, but no harvest details', async () => {
  const { w, value } = host('sighting');
  expect(w.find('[data-test=game]').exists()).toBe(true);
  expect(w.find('[data-test=harvest]').exists()).toBe(false);
  expect(w.find('[data-test=subtypes]').exists()).toBe(false); // no game picked yet
  await chip(w, 'Deer')!.trigger('click');
  expect(value.value.game).toBe('deer');
  expect(w.findAll('[data-test=subtypes] .chip').map((c) => c.text())).toEqual(['Buck', 'Doe', 'Fawn', 'Unknown']);
  await chip(w, 'Doe')!.trigger('click');
  expect(value.value.gameSubtype).toBe('doe');
  // tapping it again clears it (a subtype is optional)
  await chip(w, 'Doe')!.trigger('click');
  expect(value.value.gameSubtype).toBeNull();
});

test('changing the game drops the old subtype', async () => {
  const { w, value } = host('sighting', { game: 'deer', gameSubtype: 'buck' });
  await chip(w, 'Turkey')!.trigger('click');
  expect(value.value).toMatchObject({ game: 'turkey', gameSubtype: null });
  expect(w.findAll('[data-test=subtypes] .chip').map((c) => c.text())).toEqual(['Gobbler (tom)', 'Jake', 'Hen']);
});

test('"Other" asks for the game name; games without subtypes show none', async () => {
  const { w, value } = host('sighting');
  await chip(w, 'Other')!.trigger('click');
  const input = w.find('input[aria-label="Other game"]');
  expect(input.exists()).toBe(true);
  await input.setValue('Bobcat');
  expect(value.value.gameOther).toBe('Bobcat');
  expect(w.find('[data-test=subtypes]').exists()).toBe(false);
  await chip(w, 'Coyote')!.trigger('click');
  expect(w.find('input[aria-label="Other game"]').exists()).toBe(false);
  expect(w.find('[data-test=subtypes]').exists()).toBe(false);
});

test('a harvest has the details; antler points only for a buck or a bull', async () => {
  const { w, value } = host('harvest');
  expect(w.find('[data-test=harvest]').exists()).toBe(true);
  expect(w.find('[data-test=points]').exists()).toBe(false);
  await chip(w, 'Deer')!.trigger('click');
  expect(w.find('[data-test=points]').exists()).toBe(false); // no subtype yet
  for (const [sub, shows] of [['Buck', true], ['Doe', false], ['Fawn', false], ['Unknown', false]] as const) {
    await chip(w, sub)!.trigger('click');
    expect(w.find('[data-test=points]').exists(), sub).toBe(shows);
  }
  await chip(w, 'Elk')!.trigger('click');
  await chip(w, 'Bull')!.trigger('click');
  expect(w.find('[data-test=points]').exists()).toBe(true);
  await w.find('input[aria-label="Antler points"]').setValue('6');
  expect(value.value.antlerPoints).toBe(6);
  await chip(w, 'Cow')!.trigger('click');
  expect(w.find('[data-test=points]').exists()).toBe(false);
  await chip(w, 'Hog')!.trigger('click');
  for (const sub of ['Boar', 'Sow', 'Shoat']) {
    await chip(w, sub)!.trigger('click');
    expect(w.find('[data-test=points]').exists(), sub).toBe(false);
  }
});

test('weapon and weight; the unit follows the app setting and can be switched', async () => {
  const { w, value } = host('harvest', { game: 'hog' });
  await chip(w, 'Crossbow', '[data-test=harvest]')!.trigger('click');
  expect(value.value.weapon).toBe('crossbow');
  expect(chip(w, 'lb')!.classes()).toContain('active');
  await w.find('input[aria-label="Weight"]').setValue('142.5');
  expect(value.value).toMatchObject({ weight: 142.5, weightUnit: 'lb' });
  await chip(w, 'kg')!.trigger('click');
  expect(value.value.weightUnit).toBe('kg');
  await w.find('input[aria-label="Weight"]').setValue('');
  expect(value.value.weight).toBeNull();

  setSettings({ units: 'metric' });
  const metric = host('harvest', { game: 'hog' });
  expect(chip(metric.w, 'kg')!.classes()).toContain('active');
  await metric.w.find('input[aria-label="Weight"]').setValue('64');
  expect(metric.value.value).toMatchObject({ weight: 64, weightUnit: 'kg' });
});

test('switching the type hides the fields but keeps the values until the spot is saved', async () => {
  const { w, value, type } = host('harvest', { game: 'deer', gameSubtype: 'buck', weapon: 'bow', antlerPoints: 8 });
  type.value = 'sighting';
  await w.vm.$nextTick();
  expect(w.find('[data-test=harvest]').exists()).toBe(false);
  expect(chip(w, 'Buck')!.classes()).toContain('active');
  type.value = 'stand';
  await w.vm.$nextTick();
  expect(w.text()).toBe('');
  type.value = 'harvest';
  await w.vm.$nextTick();
  expect(w.find('input[aria-label="Antler points"]').element).toHaveProperty('value', '8');
  expect(value.value).toMatchObject({ weapon: 'bow', antlerPoints: 8 });
});

test('the harvest details say they stay private and are not a harvest report', () => {
  const t = host('harvest').w.find('[data-test=harvest]').text();
  expect(t).toMatch(/Stays on this phone/);
  expect(t).toMatch(/leaves it out unless you check it/);
  expect(t).toMatch(/not a harvest report/);
});

test('an "Other" weapon asks for its name; other weapons do not', async () => {
  const { w, value } = host('harvest', { game: 'hog' });
  expect(w.find('input[aria-label="Other weapon"]').exists()).toBe(false);
  await chip(w, 'Other', '[data-test=harvest]')!.trigger('click');
  const input = w.find('input[aria-label="Other weapon"]');
  expect(input.attributes('maxlength')).toBe('60');
  await input.setValue('Spear');
  expect(value.value).toMatchObject({ weapon: 'other', weaponOther: 'Spear' });
  await chip(w, 'Bow', '[data-test=harvest]')!.trigger('click');
  expect(w.find('input[aria-label="Other weapon"]').exists()).toBe(false);
  // the sighting form never shows it
  expect(host('sighting', { game: 'hog', weapon: 'other' }).w.find('input[aria-label="Other weapon"]').exists()).toBe(false);
});

describe('date and time taken', () => {
  const taken = new Date(2026, 10, 14, 6, 42).getTime();
  const input = (w: ReturnType<typeof mount>) => w.find('input[aria-label="Date and time taken"]');

  test('only on a harvest, as a native date-time picker in local time', () => {
    const { w } = host('harvest', { takenAt: taken });
    expect(input(w).attributes('type')).toBe('datetime-local');
    expect((input(w).element as HTMLInputElement).value).toBe('2026-11-14T06:42');
    expect(w.find('[data-test=taken]').text()).toContain('Date and time taken');
    for (const icon of ['sighting', 'stand', 'pin']) expect(input(host(icon, { takenAt: taken }).w).exists(), icon).toBe(false);
  });

  test('picking a date and time updates the spot; clearing it sets none', async () => {
    const { w, value } = host('harvest', { takenAt: taken });
    await input(w).setValue('2026-11-15T17:05');
    expect(value.value.takenAt).toBe(new Date(2026, 10, 15, 17, 5).getTime());
    expect(w.find('[data-test=taken-unset]').exists()).toBe(false);
    await input(w).setValue('');
    expect(value.value.takenAt).toBeNull();
    expect(w.find('[data-test=taken-unset]').text()).toContain('Not set');
  });

  test('not set: "Now" fills in the current time', async () => {
    const { w, value } = host('harvest');
    const before = Date.now();
    await chip(w, 'Now', '[data-test=taken-unset]')!.trigger('click');
    expect(value.value.takenAt).toBeGreaterThanOrEqual(before);
    expect(value.value.takenAt).toBeLessThanOrEqual(Date.now());
    expect(w.find('[data-test=taken-unset]').exists()).toBe(false);
  });

  test('not set on a saved spot: one tap uses the date marked; nothing is filled in without it', async () => {
    const created = new Date(2026, 10, 15, 7, 30).getTime();
    const { w, value } = host('harvest', {}, created);
    expect(value.value.takenAt).toBeNull(); // showing the form changes nothing
    const use = chip(w, `Use date marked (${takenDate(created)})`, '[data-test=taken-unset]')!;
    await use.trigger('click');
    expect(value.value.takenAt).toBe(created);
    // without a created date (a new spot) the option isn't offered
    expect(host('harvest').w.find('[data-test=taken-unset]').text()).not.toContain('Use date marked');
  });

  test('switching the type away and back keeps the time until the spot is saved', async () => {
    const { w, value, type } = host('harvest', { takenAt: taken });
    type.value = 'sighting';
    await w.vm.$nextTick();
    expect(input(w).exists()).toBe(false);
    type.value = 'harvest';
    await w.vm.$nextTick();
    expect((input(w).element as HTMLInputElement).value).toBe('2026-11-14T06:42');
    expect(value.value.takenAt).toBe(taken);
  });
});
