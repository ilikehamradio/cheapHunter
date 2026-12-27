/**
 * The forecast's one "Cameras:" picker, as on the CheapHunter Forecast web app (its tab bar's picker): everything,
 * each property ("All cameras at West Fork") and each camera, in one drop-down. The Forecast screen and the Season
 * log show the same choice (forecastPick), so the whole forecast follows it.
 *
 * Values: "all", "p:<property id>", "c:<camera id>", "mix" (cameras checked one by one, CameraMix.vue).
 */
import type { Selection } from './forecastServer';
import { cameraLabels } from './serverUpload';

export type CamPickOpt = { value: string; label: string; title: string };
/** One block of choices: a property (an optgroup with its name), or a plain list (label null). */
export type CamPickGroup = { label: string | null; opts: CamPickOpt[] };
export type CamPickCamera = { camera: string; name: string; property_id?: number };
export type CamPickProperty = { property_id: number; name: string };

/**
 * The picker's choices after its first one ("All properties" or "All cameras", see allLabel). With one property:
 * its cameras (and "All cameras at <it>" when it's the one picked, so the choice still shows). With several: a
 * group for each property with cameras, its "All cameras at …" first, then cameras under no property.
 */
export function cameraPickGroups(props: CamPickProperty[], cams: CamPickCamera[], pickedProperty?: number): CamPickGroup[] {
  const labels = cameraLabels(cams);
  const camOpt = (c: CamPickCamera): CamPickOpt => ({ value: `c:${c.camera}`, label: labels.get(c.camera) ?? c.name, title: c.name });
  const withCams = props.filter((p) => cams.some((c) => c.property_id === p.property_id));
  if (withCams.length < 2) {
    const own = pickedProperty !== undefined ? withCams.find((p) => p.property_id === pickedProperty) : undefined;
    const lead = own ? [{ value: `p:${own.property_id}`, label: `All cameras at ${own.name}`, title: own.name }] : [];
    return [{ label: null, opts: [...lead, ...cams.map(camOpt)] }];
  }
  const loose = cams.filter((c) => !withCams.some((p) => p.property_id === c.property_id));
  return [
    ...withCams.map((p) => ({
      label: p.name,
      opts: [{ value: `p:${p.property_id}`, label: `All cameras at ${p.name}`, title: p.name }, ...cams.filter((c) => c.property_id === p.property_id).map(camOpt)],
    })),
    ...(loose.length ? [{ label: 'Other cameras', opts: loose.map(camOpt) }] : []),
  ];
}

/** The first choice: "All properties" when the choices span several, else "All cameras" (as the web app says). */
export const allLabel = (groups: CamPickGroup[]) => (groups.filter((g) => g.label && g.label !== 'Other cameras').length > 1 ? 'All properties' : 'All cameras');

/** The picker's value for a choice. */
export const cameraPickValue = (propertyId?: number, cameraId?: string, mix?: Selection) =>
  mix ? 'mix' : cameraId ? `c:${cameraId}` : propertyId !== undefined ? `p:${propertyId}` : 'all';

/** A picker value back to the choice; a camera brings its property along (propertyOf). */
export function parseCameraPick(v: string, propertyOf: (camera: string) => number | undefined): { propertyId?: number; cameraId?: string; mix?: Selection } {
  if (v.startsWith('p:')) return { propertyId: Number(v.slice(2)), cameraId: undefined, mix: undefined };
  if (v.startsWith('c:')) return { propertyId: propertyOf(v.slice(2)), cameraId: v.slice(2), mix: undefined };
  return { propertyId: undefined, cameraId: undefined, mix: undefined };
}

// ---- several cameras at once ("Pick cameras…"), as on the server's older web page

/** The cameras a choice covers, of the ones this key can see. */
export function camerasOf(cams: CamPickCamera[], sel: Selection | undefined): string[] {
  if (!sel) return cams.map((c) => c.camera);
  return cams.filter((c) => sel.cameras?.includes(c.camera) || (c.property_id !== undefined && sel.properties?.includes(c.property_id))).map((c) => c.camera);
}

/**
 * The checked cameras as a choice: everything is "all", one whole property or one camera is that choice, and a whole
 * property inside a mix goes by its id (so a camera added there later counts too). null: nothing is checked.
 */
export function mixPick(cams: CamPickCamera[], props: CamPickProperty[], checked: string[]): { propertyId?: number; cameraId?: string; mix?: Selection } | null {
  const on = cams.filter((c) => checked.includes(c.camera));
  if (!on.length) return null;
  const none = { propertyId: undefined, cameraId: undefined, mix: undefined };
  if (on.length === cams.length) return none;
  if (on.length === 1) return { propertyId: on[0].property_id, cameraId: on[0].camera, mix: undefined };
  const whole = props.filter((p) => {
    const own = cams.filter((c) => c.property_id === p.property_id);
    return own.length > 0 && own.every((c) => on.includes(c));
  });
  const loose = on.filter((c) => !whole.some((p) => p.property_id === c.property_id));
  if (whole.length === 1 && !loose.length) return { ...none, propertyId: whole[0].property_id };
  return { ...none, mix: { ...(whole.length ? { properties: whole.map((p) => p.property_id) } : {}), ...(loose.length ? { cameras: loose.map((c) => c.camera) } : {}) } };
}

/** "3 cameras at 2 properties" for the choice shown. */
export function mixLabel(cams: CamPickCamera[], sel: Selection | undefined): string {
  const on = camerasOf(cams, sel), at = new Set(cams.filter((c) => on.includes(c.camera)).map((c) => c.property_id)).size;
  return `${on.length} camera${on.length === 1 ? '' : 's'}${at > 1 ? ` at ${at} properties` : ''}`;
}
