import { addDays, getWeekStart } from "@/lib/date";
import { addOperatingDays, dateKey, isOperatingDay } from "@/lib/operatingDays";
import { ensureSeedData } from "@/lib/ensureSeedData";
import { prisma } from "@/lib/prisma";
import {
  PLANNER_DAYS,
  type EquipmentPattern,
  type PlannerAiContext,
  type PlannerDay,
  type PlannerEquipmentSnapshot,
} from "@/lib/ai/types";

const DAY_MS = 24 * 60 * 60 * 1000;

const JS_WEEKDAY_TO_DAY: Record<number, PlannerDay | null> = {
  0: null,
  1: "月",
  2: "火",
  3: "水",
  4: "木",
  5: "金",
  6: "土",
};

export function getPlannerDayForDate(date: Date): PlannerDay | null {
  return JS_WEEKDAY_TO_DAY[date.getDay()] ?? null;
}

export function getDateForPlannerDay(weekStart: Date, day: PlannerDay) {
  const idx = PLANNER_DAYS.indexOf(day);
  return addDays(weekStart, idx);
}

function slotKey(equipmentId: number, day: string, slot: string) {
  return `${equipmentId}|${day}|${slot}`;
}

export async function loadPlannerAiContext(weekStartInput?: Date): Promise<PlannerAiContext> {
  await ensureSeedData();
  const weekStart = getWeekStart(weekStartInput ?? new Date());
  const weekEnd = addDays(weekStart, 6);
  const historySince = addDays(weekStart, -7 * 8);

  const [equipment, schedules, historyPlans, nonOperatingDays, operatingDays] =
    await Promise.all([
      prisma.equipment.findMany({ where: { isActive: true }, orderBy: { id: "asc" } }),
      prisma.maintenancePlan.findMany({ where: { weekStart }, orderBy: { createdAt: "asc" } }),
      prisma.maintenancePlan.findMany({
        where: { weekStart: { gte: historySince, lte: weekEnd } },
        select: { equipmentId: true, day: true, slot: true },
      }),
      prisma.nonOperatingDay.findMany({
        where: { date: { lte: weekEnd } },
        select: { date: true },
      }),
      prisma.operatingDay.findMany({
        where: { date: { lte: weekEnd } },
        select: { date: true },
      }),
    ]);

  const nonOperatingDateKeys = new Set(nonOperatingDays.map((r) => dateKey(r.date)));
  const operatingOverrideDateKeys = new Set(operatingDays.map((r) => dateKey(r.date)));

  const scheduledCountByEquipment = schedules.reduce<Record<number, number>>((acc, row) => {
    acc[row.equipmentId] = (acc[row.equipmentId] ?? 0) + 1;
    return acc;
  }, {});

  const today = new Date();
  const todayDay = getPlannerDayForDate(today);
  const todayLabel = today.toLocaleDateString("ja-JP", {
    month: "numeric",
    day: "numeric",
    weekday: "short",
  });

  const equipmentSnapshots: PlannerEquipmentSnapshot[] = equipment.map((item) => {
    let required = 0;
    if (item.scheduleType === "times_per_week") {
      required = Math.max(1, item.timesPerWeek ?? 1);
    } else {
      const nextDueAt = addOperatingDays(
        new Date(item.lastDoneAt),
        item.cycleDays,
        nonOperatingDateKeys,
        operatingOverrideDateKeys,
      );
      required = nextDueAt <= weekEnd ? 1 : 0;
    }
    const scheduled = scheduledCountByEquipment[item.id] ?? 0;
    const missing = Math.max(0, required - scheduled);

    let overdueOperatingDays = 0;
    if (item.scheduleType !== "times_per_week" && required > 0) {
      const dueAt = addOperatingDays(
        new Date(item.lastDoneAt),
        item.cycleDays,
        nonOperatingDateKeys,
        operatingOverrideDateKeys,
      );
      let cursor = normalizeDateCursor(dueAt);
      const todayNorm = normalizeDateCursor(today);
      while (cursor.getTime() < todayNorm.getTime()) {
        if (isOperatingDay(cursor, nonOperatingDateKeys, operatingOverrideDateKeys)) {
          overdueOperatingDays += 1;
        }
        cursor = addDays(cursor, 1);
      }
    }

    return {
      id: item.id,
      name: item.name,
      taskType: item.taskType,
      location: item.location,
      cycleLabel: item.cycleLabel,
      scheduleType: item.scheduleType,
      timesPerWeek: item.timesPerWeek,
      lastDoneAt: item.lastDoneAt.toISOString(),
      requiredThisWeek: required,
      scheduledThisWeek: scheduled,
      missingThisWeek: missing,
      overdueOperatingDays,
    };
  });

  const patternMap = new Map<number, { name: string; counts: Map<string, number> }>();
  for (const plan of historyPlans) {
    const eq = equipment.find((e) => e.id === plan.equipmentId);
    if (!eq) continue;
    const key = `${plan.day}|${plan.slot}`;
    if (!patternMap.has(plan.equipmentId)) {
      patternMap.set(plan.equipmentId, { name: eq.name, counts: new Map() });
    }
    const row = patternMap.get(plan.equipmentId)!;
    row.counts.set(key, (row.counts.get(key) ?? 0) + 1);
  }

  const patterns: EquipmentPattern[] = [...patternMap.entries()].map(([equipmentId, row]) => {
    let topKey: string | null = null;
    let topCount = 0;
    for (const [k, c] of row.counts) {
      if (c > topCount) {
        topCount = c;
        topKey = k;
      }
    }
    const [topDay, topSlot] = topKey?.split("|") ?? [null, null];
    return {
      equipmentId,
      equipmentName: row.name,
      topDay: topDay ?? null,
      topSlot: topSlot ?? null,
      samples: topCount,
    };
  });

  const occupiedSlots = new Set(
    schedules.map((s) => slotKey(s.equipmentId, s.day, s.slot)),
  );

  return {
    weekStartIso: weekStart.toISOString(),
    todayDay,
    todayLabel,
    equipment: equipmentSnapshots.filter((e) => e.requiredThisWeek > 0 || e.scheduledThisWeek > 0),
    patterns,
    nonOperatingDateKeys,
    operatingOverrideDateKeys,
    occupiedSlots,
  };
}

function normalizeDateCursor(value: Date) {
  const d = new Date(value);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function isSlotFree(
  ctx: PlannerAiContext,
  equipmentId: number,
  day: PlannerDay,
  slot: string,
) {
  return !ctx.occupiedSlots.has(slotKey(equipmentId, day, slot));
}

export function isDayOperatingInWeek(ctx: PlannerAiContext, weekStart: Date, day: PlannerDay) {
  const date = getDateForPlannerDay(weekStart, day);
  return isOperatingDay(date, ctx.nonOperatingDateKeys, ctx.operatingOverrideDateKeys);
}
