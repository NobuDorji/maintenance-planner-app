import { addDays } from "@/lib/date";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";

/** 実行済みの班員・メモだけを更新する（doneAt は変えない） */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const scheduleId = Number(id);
  if (Number.isNaN(scheduleId)) {
    return Response.json({ error: "IDが不正です。" }, { status: 400 });
  }

  const body = (await request.json()) as {
    teamMemberIds?: number[];
    note?: string;
  };
  const teamMemberIds = Array.isArray(body.teamMemberIds)
    ? body.teamMemberIds.map((v) => Number(v)).filter((v) => !Number.isNaN(v))
    : [];
  const note = body.note?.trim() ?? "";

  const existing = await prisma.maintenancePlan.findUnique({
    where: { id: scheduleId },
  });
  if (!existing) {
    return Response.json({ error: "計画が見つかりません。" }, { status: 404 });
  }
  if (existing.status !== "done") {
    return Response.json(
      { error: "実行済みの計画のみこの操作で更新できます。" },
      { status: 400 },
    );
  }

  const schedule = await prisma.$transaction(async (tx) => {
    if (teamMemberIds.length === 0) {
      return tx.maintenancePlan.update({
        where: { id: scheduleId },
        data: {
          note,
          doneByMember: { disconnect: true },
          doneByMemberNames: "",
        },
        include: { doneByMember: true },
      });
    }

    const members = await tx.teamMember.findMany({
      where: { id: { in: teamMemberIds } },
      orderBy: { id: "asc" },
    });
    const doneByMemberNames = members.map((m) => m.name).join("、");

    return tx.maintenancePlan.update({
      where: { id: scheduleId },
      data: {
        note,
        doneByMemberNames,
        doneByMember: { connect: { id: teamMemberIds[0] } },
      },
      include: { doneByMember: true },
    });
  });

  return Response.json({ schedule });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const scheduleId = Number(id);
  if (Number.isNaN(scheduleId)) {
    return Response.json({ error: "IDが不正です。" }, { status: 400 });
  }

  const plan = await prisma.maintenancePlan.findUnique({
    where: { id: scheduleId },
    include: { equipment: true },
  });
  if (!plan) {
    return Response.json({ error: "計画が見つかりません。" }, { status: 404 });
  }

  await prisma.$transaction(async (tx) => {
    if (plan.status === "done" && plan.doneAt) {
      if (plan.equipmentLastDoneAtSnapshot != null) {
        await tx.equipment.update({
          where: { id: plan.equipmentId },
          data: { lastDoneAt: plan.equipmentLastDoneAtSnapshot },
        });
      } else {
        const latestOther = await tx.maintenancePlan.findFirst({
          where: {
            equipmentId: plan.equipmentId,
            status: "done",
            doneAt: { not: null },
            id: { not: plan.id },
          },
          orderBy: { doneAt: "desc" },
        });
        if (latestOther?.doneAt) {
          await tx.equipment.update({
            where: { id: plan.equipmentId },
            data: { lastDoneAt: latestOther.doneAt },
          });
        } else {
          await tx.equipment.update({
            where: { id: plan.equipmentId },
            data: {
              lastDoneAt: addDays(plan.doneAt, -plan.equipment.cycleDays),
            },
          });
        }
      }
    }

    await tx.maintenancePlan.delete({
      where: { id: scheduleId },
    });
  });

  revalidatePath("/history");
  revalidatePath("/");

  return Response.json({ ok: true });
}
