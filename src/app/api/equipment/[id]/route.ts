import { prisma } from "@/lib/prisma";

const toCycleLabel = (cycleDays: number) => {
  if (cycleDays === 7) return "週1";
  if (cycleDays === 30) return "月1";
  return `${cycleDays}日ごと`;
};

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const equipmentId = Number(id);
  if (Number.isNaN(equipmentId)) {
    return Response.json({ error: "IDが不正です。" }, { status: 400 });
  }

  const body = (await request.json()) as {
    name?: string;
    location?: string;
    taskType?: string;
    cycleDays?: number;
    lastDoneAt?: string;
  };

  const cycleDays = Number(body.cycleDays);
  if (Number.isNaN(cycleDays) || cycleDays <= 0) {
    return Response.json({ error: "周期日数が不正です。" }, { status: 400 });
  }

  const item = await prisma.equipment.update({
    where: { id: equipmentId },
    data: {
      name: body.name?.trim(),
      location: body.location?.trim(),
      taskType: body.taskType?.trim(),
      cycleDays,
      cycleLabel: toCycleLabel(cycleDays),
      lastDoneAt: body.lastDoneAt ? new Date(body.lastDoneAt) : undefined,
    },
  });

  return Response.json({ item });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const equipmentId = Number(id);
  if (Number.isNaN(equipmentId)) {
    return Response.json({ error: "IDが不正です。" }, { status: 400 });
  }

  await prisma.equipment.update({
    where: { id: equipmentId },
    data: { isActive: false },
  });
  return Response.json({ ok: true });
}
