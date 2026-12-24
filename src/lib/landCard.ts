/**
 * The land card's actions (components/ParcelCard.vue): where they start, and what the land is called in them. Only
 * what the card already shows is used: the public land's unit name, or "Parcel <ID>" / "Property lines" for a tax
 * parcel. Never an owner's name, address, value or legal description.
 */
import type { FeatureRow } from './db';
import type { Bbox } from './sources';
import { pointInGeometry } from './geo';

/**
 * The point the card's Mark spot, Measure and Navigate use: where the land was tapped; else (opened from a list or a
 * search) the map center when it's on the land; else the middle of the land's bounds.
 */
export function landPoint(
  f: Pick<FeatureRow, 'geom' | 'minx' | 'miny' | 'maxx' | 'maxy'>,
  at: [number, number] | null | undefined,
  center: [number, number],
): [number, number] {
  if (at) return at;
  try {
    if (pointInGeometry(center, JSON.parse(f.geom))) return center;
  } catch {
    // a broken shape: fall back to its bounds
  }
  return [(f.minx + f.maxx) / 2, (f.miny + f.maxy) / 2];
}

/** The land's name in the card's actions (the navigation banner, the offline area): never who owns it. */
export function landName(f: Pick<FeatureRow, 'kind' | 'unit_name' | 'owner' | 'parcel_no'>): string {
  if (f.kind === 'public') return f.unit_name || f.owner || 'Public land';
  return f.parcel_no ? `Parcel ${f.parcel_no}` : 'Property lines';
}

/** The land's bounds, for "Save offline" (the map frames the whole piece). */
export const landBbox = (f: Pick<FeatureRow, 'minx' | 'miny' | 'maxx' | 'maxy'>): Bbox => [f.minx, f.miny, f.maxx, f.maxy];
