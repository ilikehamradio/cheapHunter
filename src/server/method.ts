/** How it works: the one number it reads from the server (minutes between photos of one visit), or null. */
export function visitGap(raw: unknown): number | null {
  const v = raw && typeof raw === 'object' ? (raw as Record<string, unknown>).visit_gap_minutes : null;
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 180 ? v : null;
}
