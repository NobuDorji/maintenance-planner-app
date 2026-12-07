import { syncLastDoneToHistory } from "@/lib/syncLastDoneHistory";
import { prisma } from "@/lib/prisma";

const toCycleLabel = (cycleDays: number, scheduleType: string, timesPerWeek?: number) => {
  if (scheduleType === "times_per_week") return `週${timesPerWeek ?? 1}`;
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
    scheduleType?: "interval_days" | "times_per_week";
    timesPerWeek?: number;
    lastDoneAt?: string;
  };

  const cycleDays = Number(body.cycleDays);
  const scheduleType =
    body.scheduleType === "times_per_week" ? "times_per_week" : "interval_days";
  const timesPerWeek =
    scheduleType === "times_per_week" ? Number(body.timesPerWeek ?? 0) : null;
  if (scheduleType === "interval_days" && (Number.isNaN(cycleDays) || cycleDays <= 0)) {
    return Response.json({ error: "周期日数が不正です。" }, { status: 400 });
  }
  if (
    scheduleType === "times_per_week" &&
    (Number.isNaN(timesPerWeek as number) || (timesPerWeek as number) < 1)
  ) {
    return Response.json({ error: "週回数が不正です。" }, { status: 400 });
  }

  const lastDoneAt = body.lastDoneAt ? new Date(body.lastDoneAt) : undefined;

  const item = await prisma.equipment.update({
    where: { id: equipmentId },
    data: {
      name: body.name?.trim(),
      location: body.location?.trim(),
      taskType: body.taskType?.trim(),
      cycleDays: scheduleType === "interval_days" ? cycleDays : 7,
      scheduleType,
      timesPerWeek,
      cycleLabel: toCycleLabel(cycleDays, scheduleType, timesPerWeek as number),
      lastDoneAt,
    },
  });

  if (lastDoneAt) {
    await syncLastDoneToHistory(equipmentId, lastDoneAt);
  }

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
