import { getWeekStart } from "@/lib/date";
import { prisma } from "@/lib/prisma";
import { DEFAULT_TIME_SLOT } from "@/lib/timeSlots";

/** 日付の曜日を週間タイムテーブルの曜日ラベルへ（日は土として扱う） */
function plannerDayFromDate(date: Date): string {
  const map: Record<number, string> = {
    1: "月",
    2: "火",
    3: "水",
    4: "木",
    5: "金",
    6: "土",
  };
  return map[date.getDay()] ?? "土";
}

/**
 * 設備の前回実施日を、実行履歴（status=done の MaintenancePlan）と揃える。
 * メンテ項目設定で lastDoneAt を変えたときに履歴画面へ反映する。
 */
export async function syncLastDoneToHistory(equipmentId: number, lastDoneAt: Date) {
  const doneAt = new Date(lastDoneAt);
  doneAt.setHours(12, 0, 0, 0);

  const latestDone = await prisma.maintenancePlan.findFirst({
    where: { equipmentId, status: "done", doneAt: { not: null } },
    orderBy: { doneAt: "desc" },
  });

  const weekStart = getWeekStart(doneAt);
  const day = plannerDayFromDate(doneAt);

  if (latestDone) {
    await prisma.maintenancePlan.update({
      where: { id: latestDone.id },
      data: { doneAt, weekStart, day },
    });
    return;
  }

  await prisma.maintenancePlan.create({
    data: {
      equipmentId,
      weekStart,
      day,
      slot: DEFAULT_TIME_SLOT,
      status: "done",
      doneAt,
      note: "メンテ項目設定で登録",
      doneByMemberNames: "",
    },
  });
}
