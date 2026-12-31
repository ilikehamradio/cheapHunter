/** Only pan a covered spot into view. Omitted camera properties stay at their current values in MapLibre. */
export function spotPan(center: [number, number], point: { x: number; y: number },
  box: { width: number; height: number }, room: { left: number; right: number; top: number; bottom: number }) {
  if (point.x >= room.left + 24 && point.x <= room.right - 24 &&
      point.y >= room.top + 32 && point.y <= room.bottom - 24) return null;
  const offset: [number, number] = [(room.left + room.right - box.width) / 2, (room.top + room.bottom - box.height) / 2];
  return { center, offset, duration: 400 };
}
