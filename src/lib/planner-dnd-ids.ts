/** dnd-kit の id（`|` は日付ラベルに含まれない前提） */
export const DROPPABLE_POOL_ID = "pool";

export function eqDragId(equipmentId: number) {
  return `eq|${equipmentId}`;
}

export function schDragId(scheduleId: number) {
  return `sch|${scheduleId}`;
}

export function slotDropId(day: string, slot: string) {
  return `slot|${day}|${slot}`;
}

export function parseDragId(
  id: string,
):
  | { type: "equipment"; equipmentId: number }
  | { type: "schedule"; scheduleId: number }
  | null {
  const eqMatch = /^eq\|(\d+)$/.exec(id);
  if (eqMatch) return { type: "equipment", equipmentId: Number(eqMatch[1]) };
  const schMatch = /^sch\|(\d+)$/.exec(id);
  if (schMatch) return { type: "schedule", scheduleId: Number(schMatch[1]) };
  return null;
}

export function parseSlotDropId(id: string): { day: string; slot: string } | null {
  const m = /^slot\|([^|]+)\|(\d{2}:\d{2})$/.exec(id);
  if (!m) return null;
  return { day: m[1], slot: m[2] };
}
