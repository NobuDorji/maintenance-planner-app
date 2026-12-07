import { prisma } from "@/lib/prisma";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const scheduleId = Number(id);
  if (Number.isNaN(scheduleId)) {
    return Response.json({ error: "IDが不正です。" }, { status: 400 });
  }

  const body = (await request.json()) as { day?: string; slot?: string };
  const day = body.day?.trim() ?? "";
  const slot = body.slot?.trim() ?? "";
  if (!day || !slot) {
    return Response.json({ error: "日付枠の指定が不正です。" }, { status: 400 });
  }

  const existing = await prisma.maintenancePlan.findUnique({
    where: { id: scheduleId },
  });
  if (!existing) {
    return Response.json({ error: "計画が見つかりません。" }, { status: 404 });
  }
  if (existing.status !== "planned") {
    return Response.json({ error: "予定のみ移動できます。" }, { status: 400 });
  }

  const duplicate = await prisma.maintenancePlan.findFirst({
    where: {
      id: { not: scheduleId },
      equipmentId: existing.equipmentId,
      weekStart: existing.weekStart,
      day,
      slot,
    },
  });
  if (duplicate) {
    return Response.json(
      { error: "この設備は同じ枠にすでに計画されています。" },
      { status: 409 },
    );
  }

  const schedule = await prisma.maintenancePlan.update({
    where: { id: scheduleId },
    data: { day, slot },
    include: { doneByMember: true },
  });
  return Response.json({ schedule });
}
