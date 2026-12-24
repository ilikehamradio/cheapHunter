/**
 * The forecast's one "Cameras:" picker, as on the CheapHunter Forecast web app (its tab bar's picker): everything,
 * each property ("All cameras at West Fork") and each camera, in one drop-down. The Forecast screen and the Season
 * log show the same choice (forecastPick), so the whole forecast follows it.
 *
 * Values: "all", "p:<property id>", "c:<camera id>".
 */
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
export const cameraPickValue = (propertyId?: number, cameraId?: string) => (cameraId ? `c:${cameraId}` : propertyId !== undefined ? `p:${propertyId}` : 'all');

/** A picker value back to the choice; a camera brings its property along (propertyOf). */
export function parseCameraPick(v: string, propertyOf: (camera: string) => number | undefined): { propertyId?: number; cameraId?: string } {
  if (v.startsWith('p:')) return { propertyId: Number(v.slice(2)), cameraId: undefined };
  if (v.startsWith('c:')) return { propertyId: propertyOf(v.slice(2)), cameraId: v.slice(2) };
  return { propertyId: undefined, cameraId: undefined };
}
