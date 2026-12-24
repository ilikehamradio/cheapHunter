/**
 * The land card's actions (components/ParcelCard.vue): where they start, and what the land is called in them. Only
 * what the card already shows is used: the public land's unit name, or "Parcel <ID>" / "Property lines" for a tax
 * parcel. Never an owner's name, address, value or legal description.
 */
import type { FeatureRow } from './db';
import type { Bbox } from './sources';
import { formatAcres, pointInGeometry } from './geo';
import { LAND_COLORS, LAND_LABELS } from './publicLand';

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

/** About `km` each way around a point (a searched place's "Save offline" frame). */
export function aroundBbox([lon, lat]: [number, number], km: number): Bbox {
  const dLat = km / 111.32;
  const dLon = dLat / Math.max(0.01, Math.cos((lat * Math.PI) / 180));
  return [lon - dLon, lat - dLat, lon + dLon, lat + dLat];
}

/**
 * A piece of land in the "Which one?" chooser (components/SpotChooser.vue): a tap where land overlaps (a parcel inside
 * public land, two public units) lists each piece. Named like the land card: the public land's unit name, or
 * "Parcel <ID>" / "Property lines". Only the name, the kind, the size and the color are kept: never an owner's name,
 * address, value or legal description (CLAUDE.md rule 1).
 */
export type LandChoice = {
  land: true;
  key: string;
  name: string;
  /** "Tax parcel · 12.4 ac", "Wildlife Management Area · 59,000 ac". */
  kind: string;
  color: string;
  /** Where the land was tapped (its card's actions start there). */
  at: [number, number];
};

export function landChoice(
  f: Pick<FeatureRow, 'key' | 'kind' | 'unit_name' | 'owner' | 'parcel_no' | 'cls' | 'acres'>,
  at: [number, number],
): LandChoice {
  const kind = f.kind === 'public' ? (LAND_LABELS[f.cls ?? 'other'] ?? 'Public land') : 'Tax parcel';
  return {
    land: true,
    key: f.key,
    name: landName(f),
    kind: f.acres ? `${kind} · ${formatAcres(f.acres)}` : kind,
    color: f.kind === 'public' ? (LAND_COLORS[f.cls ?? 'other'] ?? LAND_COLORS.other) : PARCEL_COLOR,
    at,
  };
}

/** The tax-parcel lines' color on the map (map/layers.ts). */
export const PARCEL_COLOR = '#ff6f00';

/** The chooser's land rows, in the map's order: tax parcels first (smallest first), then public land (smallest first). */
export function landChoices(
  rows: Pick<FeatureRow, 'key' | 'kind' | 'unit_name' | 'owner' | 'parcel_no' | 'cls' | 'acres'>[],
  at: [number, number],
): LandChoice[] {
  const seen = new Set<string>();
  return rows
    .filter((r) => !seen.has(r.key) && seen.add(r.key))
    .sort((a, b) => (a.kind === b.kind ? (a.acres ?? 0) - (b.acres ?? 0) : a.kind === 'parcel' ? -1 : 1))
    .map((r) => landChoice(r, at));
}

export const isLandChoice = (x: unknown): x is LandChoice => !!x && typeof x === 'object' && (x as LandChoice).land === true;
