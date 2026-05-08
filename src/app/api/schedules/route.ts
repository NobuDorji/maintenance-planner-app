import { getWeekStart } from "@/lib/date";
import { prisma } from "@/lib/prisma";

export async function POST(request: Request) {
  const body = (await request.json()) as {
    equipmentId?: number;
    day?: string;
    slot?: string;
    weekStart?: string;
  };

  const equipmentId = Number(body.equipmentId);
  const day = body.day?.trim();
  const slot = body.slot?.trim();

  if (Number.isNaN(equipmentId) || !day || !slot) {
    return Response.json({ error: "入力内容が不正です。" }, { status: 400 });
  }
  const weekStart = getWeekStart(
    body.weekStart ? new Date(body.weekStart) : new Date(),
  );

  const existsSameSlot = await prisma.maintenancePlan.findFirst({
    where: { equipmentId, weekStart, day, slot },
  });
  if (existsSameSlot) {
    return Response.json(
      { error: "この設備は同じ日時枠にすでに計画されています。" },
      { status: 409 },
    );
  }

  const schedule = await prisma.maintenancePlan.create({
    data: {
      equipmentId,
      weekStart,
      day,
      slot,
      status: "planned",
    },
    include: { doneByMember: true },
  });

  return Response.json({ schedule });
}
