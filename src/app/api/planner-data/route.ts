import { ensureSeedData } from "@/lib/ensureSeedData";
import { addDays, getWeekStart } from "@/lib/date";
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

  const [equipment, teamMembers, schedules] = await Promise.all([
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
  ]);

  const dueEquipment = equipment.filter((item) => {
    const nextDueAt = addDays(new Date(item.lastDoneAt), item.cycleDays);
    return nextDueAt <= weekEnd;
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
    weekStart,
  });
}
