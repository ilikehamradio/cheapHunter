/**
 * What to call a tax parcel. Parcel layers are county tax maps: a parcel record says nothing about whether the
 * land is public or private, so the app never calls one "private". By default it's a "Tax parcel". It's
 * "Public land" only when the app's own public-land data (PAD-US, TWRA and other public-land layers) covers it:
 * every sampled point inside the parcel lies in public land. If that data is missing, still loading or fails to
 * load, the answer is "Tax parcel", never "Public land".
 */
import type { FeatureRow } from './db';
import { pointInGeometry } from './geo';

export const TAX_PARCEL = 'Tax parcel';
export const PUBLIC_LAND = 'Public land';
/** Shown wherever the app says a parcel is public land. */
export const PUBLIC_LAND_CHECK = 'From public-land maps: check the boundary on the ground and your state’s regulations.';

export type ParcelLand = {
  /** "Public land" or "Tax parcel". */
  kicker: typeof PUBLIC_LAND | typeof TAX_PARCEL;
  /** The public-land record that covers it (public land only). */
  public: FeatureRow | null;
  /** e.g. "Catoosa WMA (Tennessee Wildlife Resources Agency)"; public land only. */
  name: string | null;
};

const taxParcel: ParcelLand = { kicker: TAX_PARCEL, public: null, name: null };

function geometryOf(f: Pick<FeatureRow, 'geom'>): GeoJSON.Geometry | null {
  try {
    const g = JSON.parse(f.geom);
    return g && (g.type === 'Polygon' || g.type === 'MultiPolygon') ? g : null;
  } catch {
    return null;
  }
}

/** "Unit (Manager)", or whichever of the two is known. */
export function publicLandName(p: Pick<FeatureRow, 'unit_name' | 'owner'>): string | null {
  const unit = p.unit_name?.trim() || null;
  const manager = p.owner?.trim() || null;
  if (unit && manager && unit !== manager) return `${unit} (${manager})`;
  return unit ?? manager;
}

/** Points inside a parcel, on a grid over its bounding box (the center first). */
export function interiorPoints(f: Pick<FeatureRow, 'geom' | 'minx' | 'miny' | 'maxx' | 'maxy'>, n = 7): [number, number][] {
  const g = geometryOf(f);
  if (!g) return [];
  const pts: [number, number][] = [[(f.minx + f.maxx) / 2, (f.miny + f.maxy) / 2]];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) pts.push([f.minx + ((i + 0.5) / n) * (f.maxx - f.minx), f.miny + ((j + 0.5) / n) * (f.maxy - f.miny)]);
  return pts.filter((p) => pointInGeometry(p, g));
}

/** The public-land record that best covers all these points; null if any point lies outside all public land. */
function coveringPublic(points: [number, number][], publics: FeatureRow[]): FeatureRow | null {
  if (!points.length) return null;
  const shapes = publics.filter((p) => p.kind === 'public').map((p) => ({ p, g: geometryOf(p) })).filter((x) => x.g);
  const hits = new Map<FeatureRow, number>();
  for (const pt of points) {
    const inside = shapes.filter((s) => pointInGeometry(pt, s.g!));
    if (!inside.length) return null; // part of it isn't public land (as far as the data shows)
    for (const s of inside) hits.set(s.p, (hits.get(s.p) ?? 0) + 1);
  }
  // the record covering the most points; on a tie, the smaller (more specific) one, e.g. a WMA inside a forest
  return [...hits.entries()].sort((a, b) => b[1] - a[1] || (a[0].acres ?? Infinity) - (b[0].acres ?? Infinity))[0]?.[0] ?? null;
}

function publicResult(p: FeatureRow | null): ParcelLand {
  return p ? { kicker: PUBLIC_LAND, public: p, name: publicLandName(p) } : taxParcel;
}

/**
 * A parcel's label from the public-land records around it. `publics` null = the public-land data couldn't be
 * read (or hasn't loaded): "Tax parcel".
 */
export function parcelLand(parcel: FeatureRow, publics: FeatureRow[] | null | undefined): ParcelLand {
  if (parcel.kind !== 'parcel' || !publics?.length) return taxParcel;
  return publicResult(coveringPublic(interiorPoints(parcel), publics));
}

/** The label at one point (a dropped pin): "Public land" if a public-land record contains the point. */
export function landAtPoint(pt: [number, number], publics: FeatureRow[] | null | undefined): ParcelLand {
  if (!publics?.length) return taxParcel;
  return publicResult(coveringPublic([pt], publics));
}

/** Loads the public-land records overlapping a parcel and labels it. Any failure: "Tax parcel". */
export async function loadParcelLand(parcel: FeatureRow, load: (b: [number, number, number, number]) => Promise<FeatureRow[]>): Promise<ParcelLand> {
  if (parcel.kind !== 'parcel') return taxParcel;
  try {
    return parcelLand(parcel, await load([parcel.minx, parcel.miny, parcel.maxx, parcel.maxy]));
  } catch {
    return taxParcel;
  }
}
