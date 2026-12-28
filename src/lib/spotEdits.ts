/**
 * The spot screens open right now, so that a place shared from another app never takes the place of a spot being
 * edited without asking (lib/incomingLocation.ts).
 */
export type SpotEditor = {
  /** Unsaved changes: ask (Save, Discard). True when the screen may be left: nothing unsaved, saved, or discarded. */
  settle(): Promise<boolean>;
};
const editors = new Set<SpotEditor>();

/** A spot screen opened; call what it returns when it closes. */
export function spotEditorOpened(e: SpotEditor): () => void {
  editors.add(e);
  return () => void editors.delete(e);
}
export const spotEditorsOpen = () => editors.size > 0;
export async function settleSpotEditors(): Promise<boolean> {
  for (const e of [...editors]) if (!(await e.settle())) return false;
  return true;
}
