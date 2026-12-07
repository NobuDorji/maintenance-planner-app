import { ensureSeedData } from "@/lib/ensureSeedData";
import { addDays, getWeekStart } from "@/lib/date";
import { addOperatingDays, dateKey } from "@/lib/operatingDays";
import { prisma } from "@/lib/prisma";

export async function GET(request: Request) {
  await ensureSeedData();
  const { searchParams } = new URL(request.url);
  const requestedWeekStart = searchParams.get("weekStart");
  const parsedDate = requestedWeekStart ? new Date(requestedWeekStart) : null;
  const baseDate =
    parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : new Date();
  const weekStart = getWeekStart(baseDate);
  const weekEnd = addDays(weekStart, 6);

  const [equipment, teamMembers, schedules, nonOperatingDays, operatingDays] = await Promise.all([
    prisma.equipment.findMany({
      where: { isActive: true },
      orderBy: { id: "asc" },
    }),
    prisma.teamMember.findMany({
      orderBy: { id: "asc" },
    }),
    prisma.maintenancePlan.findMany({
      where: { weekStart },
      orderBy: { createdAt: "asc" },
      include: { doneByMember: true },
    }),
    prisma.nonOperatingDay.findMany({
      where: { date: { lte: weekEnd } },
      orderBy: { date: "asc" },
      select: { date: true },
    }),
    prisma.operatingDay.findMany({
      where: { date: { lte: weekEnd } },
      orderBy: { date: "asc" },
      select: { date: true },
    }),
  ]);

  const nonOperatingDateKeys = new Set(nonOperatingDays.map((row) => dateKey(row.date)));
  const operatingOverrideDateKeys = new Set(operatingDays.map((row) => dateKey(row.date)));

  const scheduledCountByEquipment = schedules.reduce<Record<number, number>>((acc, row) => {
    acc[row.equipmentId] = (acc[row.equipmentId] ?? 0) + 1;
    return acc;
  }, {});
  const requiredCountByEquipment: Record<number, number> = {};
  const dueEquipment = equipment.filter((item) => {
    if (item.scheduleType === "times_per_week") {
      requiredCountByEquipment[item.id] = Math.max(1, item.timesPerWeek ?? 1);
      return true;
    }
    const nextDueAt = addOperatingDays(
      new Date(item.lastDoneAt),
      item.cycleDays,
      nonOperatingDateKeys,
      operatingOverrideDateKeys,
    );
    const required = nextDueAt <= weekEnd ? 1 : 0;
    requiredCountByEquipment[item.id] = required;
    return required > 0;
  });

  /** 実施後は次回期限が週外になり得るが、その週の枠に残る計画の表示用に設備を載せる */
  const scheduleEquipmentIds = new Set(schedules.map((s) => s.equipmentId));
  const dueIdSet = new Set(dueEquipment.map((e) => e.id));
  const equipmentForPlanner = [...dueEquipment];
  for (const eq of equipment) {
    if (scheduleEquipmentIds.has(eq.id) && !dueIdSet.has(eq.id)) {
      equipmentForPlanner.push(eq);
    }
  }
  equipmentForPlanner.sort((a, b) => a.id - b.id);

  return Response.json({
    equipment: equipmentForPlanner,
    teamMembers,
    schedules,
    requiredCountByEquipment,
    scheduledCountByEquipment,
    nonOperatingDates: nonOperatingDays.map((row) => row.date),
    operatingDates: operatingDays.map((row) => row.date),
    weekStart,
  });
}
