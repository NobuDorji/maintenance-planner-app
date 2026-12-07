import { getWeekStart } from "@/lib/date";
import { isTimeSlot } from "@/lib/timeSlots";
import { isDayOperatingInWeek, loadPlannerAiContext } from "@/lib/ai/plannerContext";
import type { PlannerDay } from "@/lib/ai/types";
import { prisma } from "@/lib/prisma";

type ProposalInput = {
  equipmentId: number;
  day: string;
  slot: string;
};

export async function POST(request: Request) {
  const body = (await request.json()) as {
    weekStart?: string;
    proposals?: ProposalInput[];
  };

  const proposals = body.proposals ?? [];
  if (proposals.length === 0) {
    return Response.json({ error: "適用する提案がありません。" }, { status: 400 });
  }

  const weekStart = getWeekStart(
    body.weekStart ? new Date(body.weekStart) : new Date(),
  );
  const ctx = await loadPlannerAiContext(weekStart);

  const created: number[] = [];
  const skipped: { equipmentId: number; day: string; slot: string; reason: string }[] =
    [];

  for (const p of proposals) {
    const day = p.day as PlannerDay;
    if (!isTimeSlot(p.slot)) {
      skipped.push({
        equipmentId: p.equipmentId,
        day: p.day,
        slot: p.slot,
        reason: "時刻枠が不正です",
      });
      continue;
    }
    if (!isDayOperatingInWeek(ctx, weekStart, day)) {
      skipped.push({
        equipmentId: p.equipmentId,
        day: p.day,
        slot: p.slot,
        reason: "非稼働日のため配置不可",
      });
      continue;
    }

    const exists = await prisma.maintenancePlan.findFirst({
      where: {
        equipmentId: p.equipmentId,
        weekStart,
        day: p.day,
        slot: p.slot,
      },
    });
    if (exists) {
      skipped.push({
        equipmentId: p.equipmentId,
        day: p.day,
        slot: p.slot,
        reason: "同じ枠に既に計画あり",
      });
      continue;
    }

    const schedule = await prisma.maintenancePlan.create({
      data: {
        equipmentId: p.equipmentId,
        weekStart,
        day: p.day,
        slot: p.slot,
        status: "planned",
        note: "AI提案から登録",
      },
    });
    created.push(schedule.id);
    ctx.occupiedSlots.add(`${p.equipmentId}|${p.day}|${p.slot}`);
  }

  return Response.json({
    ok: true,
    createdCount: created.length,
    skippedCount: skipped.length,
    createdIds: created,
    skipped,
  });
}
