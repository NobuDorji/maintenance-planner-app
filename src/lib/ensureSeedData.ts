import { prisma } from "@/lib/prisma";
import { DEFAULT_EQUIPMENT, DEFAULT_TEAM_MEMBERS } from "@/lib/defaultData";
import { LEGACY_SLOT_MAP } from "@/lib/timeSlots";

let seedEnsured = false;

async function migrateLegacyTimeSlots() {
  // 15:00→13:00 より先に 13:00→昼 へ（衝突防止）
  const order = ["08:00", "10:00", "13:00", "15:00"] as const;
  for (const legacy of order) {
    const current = LEGACY_SLOT_MAP[legacy];
    if (!current) continue;
    await prisma.maintenancePlan.updateMany({
      where: { slot: legacy },
      data: { slot: current },
    });
  }
}

export async function ensureSeedData() {
  if (seedEnsured) return;

  await migrateLegacyTimeSlots();

  const memberCount = await prisma.teamMember.count();

  for (const item of DEFAULT_EQUIPMENT) {
    const activeMatch = await prisma.equipment.findFirst({
      where: { name: item.name, isActive: true },
    });

    if (activeMatch) {
      await prisma.equipment.update({
        where: { id: activeMatch.id },
        data: {
          location: item.location,
          taskType: item.taskType,
          cycleLabel: item.cycleLabel,
          cycleDays: item.cycleDays,
          scheduleType: item.scheduleType,
          timesPerWeek: item.timesPerWeek,
          isActive: true,
        },
      });
      continue;
    }

    const inactiveSameName = await prisma.equipment.findFirst({
      where: { name: item.name, isActive: false },
    });
    if (inactiveSameName) {
      // メンテ項目設定で「削除」された既定行は復活させない
      continue;
    }

    await prisma.equipment.create({
      data: {
        ...item,
        lastDoneAt: new Date(item.lastDoneAt),
      },
    });
  }

  if (memberCount === 0) {
    await prisma.teamMember.createMany({
      data: DEFAULT_TEAM_MEMBERS.map((name) => ({ name })),
    });
  }

  seedEnsured = true;
}
