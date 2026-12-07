import { syncLastDoneToHistory } from "@/lib/syncLastDoneHistory";
import { prisma } from "@/lib/prisma";

const toCycleLabel = (cycleDays: number, scheduleType: string, timesPerWeek?: number) => {
  if (scheduleType === "times_per_week") return `週${timesPerWeek ?? 1}`;
  if (cycleDays === 7) return "週1";
  if (cycleDays === 30) return "月1";
  return `${cycleDays}日ごと`;
};

export async function GET() {
  const equipment = await prisma.equipment.findMany({
    where: { isActive: true },
    orderBy: { id: "asc" },
  });
  return Response.json({ equipment });
}

export async function POST(request: Request) {
  const body = (await request.json()) as {
    name?: string;
    location?: string;
    taskType?: string;
    cycleDays?: number;
    scheduleType?: "interval_days" | "times_per_week";
    timesPerWeek?: number;
    lastDoneAt?: string;
  };

  const name = body.name?.trim();
  const location = body.location?.trim();
  const taskType = body.taskType?.trim();
  const cycleDays = Number(body.cycleDays);
  const scheduleType =
    body.scheduleType === "times_per_week" ? "times_per_week" : "interval_days";
  const timesPerWeek =
    scheduleType === "times_per_week" ? Number(body.timesPerWeek ?? 0) : null;
  const lastDoneAt = body.lastDoneAt ? new Date(body.lastDoneAt) : new Date();

  if (!name || !location || !taskType) {
    return Response.json({ error: "入力内容が不正です。" }, { status: 400 });
  }
  if (scheduleType === "interval_days" && (Number.isNaN(cycleDays) || cycleDays <= 0)) {
    return Response.json({ error: "入力内容が不正です。" }, { status: 400 });
  }
  if (
    scheduleType === "times_per_week" &&
    (Number.isNaN(timesPerWeek as number) || (timesPerWeek as number) < 1)
  ) {
    return Response.json({ error: "入力内容が不正です。" }, { status: 400 });
  }

  const item = await prisma.equipment.create({
    data: {
      name,
      location,
      taskType,
      cycleDays: scheduleType === "interval_days" ? cycleDays : 7,
      scheduleType,
      timesPerWeek,
      cycleLabel: toCycleLabel(cycleDays, scheduleType, timesPerWeek as number),
      lastDoneAt,
      isActive: true,
    },
  });

  await syncLastDoneToHistory(item.id, lastDoneAt);

  return Response.json({ item });
}
