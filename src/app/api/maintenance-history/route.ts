import { ensureSeedData } from "@/lib/ensureSeedData";
import { prisma } from "@/lib/prisma";

type HistoryRow = {
  id: number;
  equipmentName: string;
  taskType: string;
  doneAt: string;
  doneBy: string;
  intervalDays: number | null;
  note: string;
};

export async function GET() {
  await ensureSeedData();

  const donePlans = await prisma.maintenancePlan.findMany({
    where: { status: "done", doneAt: { not: null } },
    include: { equipment: true, doneByMember: true },
    orderBy: [{ equipmentId: "asc" }, { doneAt: "asc" }],
  });

  const lastDoneByEquipment = new Map<number, Date>();
  const rows: HistoryRow[] = [];

  for (const plan of donePlans) {
    if (!plan.doneAt) continue;
    const prev = lastDoneByEquipment.get(plan.equipmentId);
    const intervalDays = prev
      ? Math.round((plan.doneAt.getTime() - prev.getTime()) / (24 * 60 * 60 * 1000))
      : null;

    rows.push({
      id: plan.id,
      equipmentName: plan.equipment.name,
      taskType: plan.equipment.taskType,
      doneAt: plan.doneAt.toISOString(),
      doneBy: plan.doneByMemberNames || plan.doneByMember?.name || "未設定",
      intervalDays,
      note: plan.note,
    });

    lastDoneByEquipment.set(plan.equipmentId, plan.doneAt);
  }

  rows.sort((a, b) => (a.doneAt < b.doneAt ? 1 : -1));
  return Response.json({ rows });
}
