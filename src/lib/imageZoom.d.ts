// Types for imageZoom.js (plain JavaScript).
export type ImageZoom = { el: HTMLElement; close: () => void; show: (src: string) => void; say: (words: string) => void; state: () => { s: number; x: number; y: number }; isOpen: () => boolean };
export type ZoomOptions = { history?: boolean; onClose?: () => void };
export const MAX_SCALE: number;
export const TAP_SCALE: number;
export function clampPan(t: { x: number; y: number }, w: number, h: number, vw: number, vh: number): { x: number; y: number };
export function zoomAround(st: { s: number; x: number; y: number }, to: number, px: number, py: number): { s: number; x: number; y: number };
export function openImageZoom(src: string, alt?: string, opts?: ZoomOptions): ImageZoom;
export function markZoomable(root: ParentNode): void;
export function enableImageZoom(root: HTMLElement, opts?: ZoomOptions & { onOpen?: (v: ImageZoom) => void }): () => void;
