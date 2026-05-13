import { prisma } from "@/lib/prisma";

const DAYS = ["月", "火", "水", "木", "金"] as const;
const SLOTS = ["08:00", "10:00", "13:00", "15:00"] as const;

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

  if (!DAYS.includes(day as (typeof DAYS)[number]) || !SLOTS.includes(slot as (typeof SLOTS)[number])) {
    return Response.json({ error: "日または時刻枠が不正です。" }, { status: 400 });
  }

  const existing = await prisma.maintenancePlan.findUnique({
    where: { id: scheduleId },
  });
  if (!existing) {
    return Response.json({ error: "計画が見つかりません。" }, { status: 404 });
  }

  if (existing.day === day && existing.slot === slot) {
    const unchanged = await prisma.maintenancePlan.findUniqueOrThrow({
      where: { id: scheduleId },
      include: { doneByMember: true },
    });
    return Response.json({ schedule: unchanged });
  }

  const clash = await prisma.maintenancePlan.findFirst({
    where: {
      equipmentId: existing.equipmentId,
      weekStart: existing.weekStart,
      day,
      slot,
      NOT: { id: scheduleId },
    },
  });
  if (clash) {
    return Response.json(
      { error: "この設備は同じ日時枠にすでに別の計画があります。" },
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
