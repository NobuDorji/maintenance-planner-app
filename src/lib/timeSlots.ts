/** 週間タイムテーブルの時刻枠（DB の slot 列に保存） */
export const TIME_SLOTS = ["早出", "8:00", "昼", "13:00"] as const;

export type TimeSlot = (typeof TIME_SLOTS)[number];

export const DEFAULT_TIME_SLOT: TimeSlot = TIME_SLOTS[0];

/** 旧ラベル → 現行ラベル（既存データの移行用） */
export const LEGACY_SLOT_MAP: Record<string, TimeSlot> = {
  "08:00": "早出",
  "10:00": "8:00",
  "13:00": "昼",
  "15:00": "13:00",
};

export function isTimeSlot(value: string): value is TimeSlot {
  return (TIME_SLOTS as readonly string[]).includes(value);
}
