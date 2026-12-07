export const PLANNER_DAYS = ["月", "火", "水", "木", "金", "土"] as const;
export type PlannerDay = (typeof PLANNER_DAYS)[number];

export type SlotPattern = {
  day: string;
  slot: string;
  count: number;
};

export type EquipmentPattern = {
  equipmentId: number;
  equipmentName: string;
  topDay: string | null;
  topSlot: string | null;
  samples: number;
};

export type PlannerEquipmentSnapshot = {
  id: number;
  name: string;
  taskType: string;
  location: string;
  cycleLabel: string;
  scheduleType: string;
  timesPerWeek: number | null;
  lastDoneAt: string;
  requiredThisWeek: number;
  scheduledThisWeek: number;
  missingThisWeek: number;
  overdueOperatingDays: number;
};

export type TodayRecommendation = {
  equipmentId: number;
  name: string;
  taskType: string;
  reason: string;
  suggestedDay: PlannerDay;
  suggestedSlot: string;
  score: number;
};

export type WeekProposal = {
  equipmentId: number;
  name: string;
  taskType: string;
  day: PlannerDay;
  slot: string;
  reason: string;
};

export type PlannerAiContext = {
  weekStartIso: string;
  todayDay: PlannerDay | null;
  todayLabel: string;
  equipment: PlannerEquipmentSnapshot[];
  patterns: EquipmentPattern[];
  nonOperatingDateKeys: Set<string>;
  operatingOverrideDateKeys: Set<string>;
  occupiedSlots: Set<string>;
};
