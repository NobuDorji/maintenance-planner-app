import { prisma } from "@/lib/prisma";
import { DEFAULT_EQUIPMENT, DEFAULT_TEAM_MEMBERS } from "@/lib/defaultData";

let seedEnsured = false;

export async function ensureSeedData() {
  if (seedEnsured) return;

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
