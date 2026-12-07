import { addDays } from "@/lib/date";
import { addOperatingDays, dateKey } from "@/lib/operatingDays";
import { prisma } from "@/lib/prisma";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const scheduleId = Number(id);

  const body = (await request.json()) as {
    teamMemberIds?: number[];
    note?: string;
  };
  const teamMemberIds = Array.isArray(body.teamMemberIds)
    ? body.teamMemberIds.map((idValue) => Number(idValue)).filter((idValue) => !Number.isNaN(idValue))
    : [];
  const note = body.note?.trim() ?? "";

  if (Number.isNaN(scheduleId)) {
    return Response.json({ error: "入力内容が不正です。" }, { status: 400 });
  }

  const planExists = await prisma.maintenancePlan.findUnique({
    where: { id: scheduleId },
    select: { id: true },
  });
  if (!planExists) {
    return Response.json({ error: "計画が見つかりません。" }, { status: 404 });
  }

  const doneAt = new Date();
  const nextLastDoneAt = async (
    tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
    equipmentId: number,
  ) => {
    const equipment = await tx.equipment.findUnique({
      where: { id: equipmentId },
      select: { lastDoneAt: true, cycleDays: true },
    });
    if (!equipment) return doneAt;

    const nonOperatingDays = await tx.nonOperatingDay.findMany({
      where: { date: { gte: new Date(equipment.lastDoneAt) } },
      select: { date: true },
    });
    const operatingDays = await tx.operatingDay.findMany({
      where: { date: { gte: new Date(equipment.lastDoneAt) } },
      select: { date: true },
    });
    const nonOperatingDateKeys = new Set(nonOperatingDays.map((row) => dateKey(row.date)));
    const operatingOverrideDateKeys = new Set(operatingDays.map((row) => dateKey(row.date)));
    const expectedDueAt = addOperatingDays(
      new Date(equipment.lastDoneAt),
      equipment.cycleDays,
      nonOperatingDateKeys,
      operatingOverrideDateKeys,
    );
    // 前倒し実行（まだ次回期限前）の場合は、次回期限日を実績日に繰り上げて
    // 「次週分を消化した」扱いにする。
    return doneAt < expectedDueAt ? expectedDueAt : doneAt;
  };
  const schedule = await prisma.$transaction(async (tx) => {
    const beforePlan = await tx.maintenancePlan.findUniqueOrThrow({
      where: { id: scheduleId },
    });
    const equipmentBefore = await tx.equipment.findUniqueOrThrow({
      where: { id: beforePlan.equipmentId },
      select: { lastDoneAt: true },
    });
    const equipmentLastDoneAtSnapshot = equipmentBefore.lastDoneAt;

    if (teamMemberIds.length === 0) {
      const updated = await tx.maintenancePlan.update({
        where: { id: scheduleId },
        data: {
          status: "done",
          doneAt,
          doneByMember: { disconnect: true },
          doneByMemberNames: "",
          note,
          equipmentLastDoneAtSnapshot,
        },
        include: { doneByMember: true },
      });

      const normalizedLastDoneAt = await nextLastDoneAt(tx, updated.equipmentId);
      await tx.equipment.update({
        where: { id: updated.equipmentId },
        data: { lastDoneAt: normalizedLastDoneAt },
      });
      return updated;
    }

    const members = await tx.teamMember.findMany({
      where: { id: { in: teamMemberIds } },
      orderBy: { id: "asc" },
    });
    const doneByMemberNames = members.map((member) => member.name).join("、");

    const updated = await tx.maintenancePlan.update({
      where: { id: scheduleId },
      data: {
        status: "done",
        doneAt,
        doneByMember: {
          connect: { id: teamMemberIds[0] },
        },
        doneByMemberNames,
        note,
        equipmentLastDoneAtSnapshot,
      },
      include: { doneByMember: true },
    });

    const normalizedLastDoneAt = await nextLastDoneAt(tx, updated.equipmentId);
    await tx.equipment.update({
      where: { id: updated.equipmentId },
      data: { lastDoneAt: normalizedLastDoneAt },
    });
    return updated;
  });

  return Response.json({ schedule });
}
