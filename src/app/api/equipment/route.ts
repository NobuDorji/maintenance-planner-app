import { prisma } from "@/lib/prisma";

const toCycleLabel = (cycleDays: number) => {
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
    lastDoneAt?: string;
  };

  const name = body.name?.trim();
  const location = body.location?.trim();
  const taskType = body.taskType?.trim();
  const cycleDays = Number(body.cycleDays);
  const lastDoneAt = body.lastDoneAt ? new Date(body.lastDoneAt) : new Date();

  if (!name || !location || !taskType || Number.isNaN(cycleDays) || cycleDays <= 0) {
    return Response.json({ error: "入力内容が不正です。" }, { status: 400 });
  }

  const item = await prisma.equipment.create({
    data: {
      name,
      location,
      taskType,
      cycleDays,
      cycleLabel: toCycleLabel(cycleDays),
      lastDoneAt,
      isActive: true,
    },
  });
  return Response.json({ item });
}
