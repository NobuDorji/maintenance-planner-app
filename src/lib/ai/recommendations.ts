import { getWeekStart } from "@/lib/date";
import { TIME_SLOTS } from "@/lib/timeSlots";
import {
  getDateForPlannerDay,
  getPlannerDayForDate,
  isDayOperatingInWeek,
  isSlotFree,
} from "@/lib/ai/plannerContext";
import {
  PLANNER_DAYS,
  type PlannerAiContext,
  type PlannerDay,
  type TodayRecommendation,
  type WeekProposal,
} from "@/lib/ai/types";

const PLANNER_DAYS_ORDER: readonly PlannerDay[] = PLANNER_DAYS;

function patternFor(ctx: PlannerAiContext, equipmentId: number) {
  return ctx.patterns.find((p) => p.equipmentId === equipmentId) ?? null;
}

function scoreDaySlot(
  ctx: PlannerAiContext,
  equipmentId: number,
  day: PlannerDay,
  slot: string,
  weekStart: Date,
) {
  if (!isDayOperatingInWeek(ctx, weekStart, day)) return -999;
  if (!isSlotFree(ctx, equipmentId, day, slot)) return -999;

  let score = 0;
  const pat = patternFor(ctx, equipmentId);
  if (pat?.topDay === day) score += 12;
  if (pat?.topSlot === slot) score += 10;
  if (ctx.todayDay === day) score += 8;

  const date = getDateForPlannerDay(weekStart, day);
  const dayIndex = date.getDay();
  score += (6 - Math.abs(dayIndex - 3)) * 0.5;

  return score;
}

function pickBestSlot(
  ctx: PlannerAiContext,
  equipmentId: number,
  weekStart: Date,
  preferDay?: PlannerDay,
): { day: PlannerDay; slot: string; score: number } | null {
  let best: { day: PlannerDay; slot: string; score: number } | null = null;
  const dayCandidates: PlannerDay[] = preferDay
    ? [preferDay, ...PLANNER_DAYS_ORDER.filter((d) => d !== preferDay)]
    : [...PLANNER_DAYS_ORDER];

  for (const day of dayCandidates) {
    for (const slot of TIME_SLOTS) {
      const score = scoreDaySlot(ctx, equipmentId, day, slot, weekStart);
      if (score < 0) continue;
      if (!best || score > best.score) {
        best = { day, slot, score };
      }
    }
  }
  return best;
}

export function buildTodayRecommendations(
  ctx: PlannerAiContext,
  limit = 3,
): TodayRecommendation[] {
  const weekStart = getWeekStart(new Date(ctx.weekStartIso));
  const today = getPlannerDayForDate(new Date());

  const ranked = ctx.equipment
    .filter((e) => e.missingThisWeek > 0)
    .map((e) => {
      const pick = pickBestSlot(ctx, e.id, weekStart, today ?? undefined);
      if (!pick) return null;

      let reason = `今週あと ${e.missingThisWeek} 件必要`;
      if (e.overdueOperatingDays > 0) {
        reason = `期限超過（稼働日ベース ${e.overdueOperatingDays} 日）`;
      } else if (e.scheduleType === "times_per_week") {
        reason = `週 ${e.timesPerWeek ?? 1} 回のうち未計画あり`;
      }

      const pat = patternFor(ctx, e.id);
      if (pat?.topDay && pat.topSlot) {
        reason += `。過去は ${pat.topDay}/${pat.topSlot} が多い`;
      }

      const score =
        pick.score +
        e.missingThisWeek * 20 +
        e.overdueOperatingDays * 15 +
        (today && pick.day === today ? 5 : 0);

      return {
        equipmentId: e.id,
        name: e.name,
        taskType: e.taskType,
        reason,
        suggestedDay: pick.day,
        suggestedSlot: pick.slot,
        score,
      };
    })
    .filter((row): row is TodayRecommendation => row != null)
    .sort((a, b) => b.score - a.score);

  return ranked.slice(0, limit);
}

export function buildWeekProposals(ctx: PlannerAiContext): WeekProposal[] {
  const weekStart = getWeekStart(new Date(ctx.weekStartIso));
  const proposals: WeekProposal[] = [];
  const localOccupied = new Set(ctx.occupiedSlots);

  const isFreeLocal = (equipmentId: number, day: PlannerDay, slot: string) =>
    !localOccupied.has(`${equipmentId}|${day}|${slot}`);

  const scoreWithLocal = (equipmentId: number, day: PlannerDay, slot: string) => {
    if (!isDayOperatingInWeek(ctx, weekStart, day)) return -999;
    if (!isFreeLocal(equipmentId, day, slot)) return -999;
    return scoreDaySlot(ctx, equipmentId, day, slot, weekStart);
  };

  const sortedEquipment = [...ctx.equipment]
    .filter((e) => e.missingThisWeek > 0)
    .sort((a, b) => {
      const sa = a.overdueOperatingDays * 100 + a.missingThisWeek * 10;
      const sb = b.overdueOperatingDays * 100 + b.missingThisWeek * 10;
      return sb - sa;
    });

  for (const eq of sortedEquipment) {
    for (let i = 0; i < eq.missingThisWeek; i += 1) {
      let best: { day: PlannerDay; slot: string; score: number } | null = null;
      for (const day of PLANNER_DAYS_ORDER) {
        for (const slot of TIME_SLOTS) {
          const score = scoreWithLocal(eq.id, day, slot);
          if (score < 0) continue;
          if (!best || score > best.score) {
            best = { day, slot, score };
          }
        }
      }
      if (!best) continue;

      localOccupied.add(`${eq.id}|${best.day}|${best.slot}`);

      const pat = patternFor(ctx, eq.id);
      let reason = "今週の未計画を埋める提案";
      if (pat?.topDay === best.day && pat?.topSlot === best.slot) {
        reason = `過去の手動計画が多い ${best.day}/${best.slot} を優先`;
      } else if (pat?.topDay || pat?.topSlot) {
        reason = `過去傾向（${pat.topDay ?? "—"}/${pat.topSlot ?? "—"}）を参考に配置`;
      }

      proposals.push({
        equipmentId: eq.id,
        name: eq.name,
        taskType: eq.taskType,
        day: best.day,
        slot: best.slot,
        reason,
      });
    }
  }

  return proposals;
}

export function formatContextSummary(ctx: PlannerAiContext): string {
  const due = ctx.equipment.filter((e) => e.missingThisWeek > 0);
  const lines = [
    `対象週開始: ${ctx.weekStartIso}`,
    `今日: ${ctx.todayLabel}${ctx.todayDay ? `（${ctx.todayDay}）` : ""}`,
    `未計画が必要な設備: ${due.length} 件`,
  ];
  for (const e of due.slice(0, 12)) {
    lines.push(
      `- ${e.name}（${e.taskType}）: 必要${e.requiredThisWeek} / 済${e.scheduledThisWeek} / 不足${e.missingThisWeek}${e.overdueOperatingDays > 0 ? ` / 超過${e.overdueOperatingDays}稼働日` : ""}`,
    );
  }
  if (ctx.patterns.length > 0) {
    lines.push("手動計画の傾向（上位）:");
    for (const p of ctx.patterns.slice(0, 8)) {
      if (p.topDay && p.topSlot) {
        lines.push(`- ${p.equipmentName}: ${p.topDay}/${p.topSlot}（${p.samples}回）`);
      }
    }
  }
  return lines.join("\n");
}

export function fallbackAdviseReply(
  ctx: PlannerAiContext,
  userMessage: string,
  todayPicks: TodayRecommendation[],
): string {
  const lower = userMessage.toLowerCase();
  const asksToday =
    userMessage.includes("今日") ||
    lower.includes("today") ||
    userMessage.includes("何のメンテ") ||
    userMessage.includes("何を");

  if (asksToday && todayPicks.length > 0) {
    const items = todayPicks
      .map(
        (t, i) =>
          `${i + 1}. ${t.name}（${t.taskType}）→ ${t.suggestedDay}/${t.suggestedSlot} … ${t.reason}`,
      )
      .join("\n");
    return `今日のおすすめは次のとおりです。\n\n${items}\n\n※非稼働日・既存計画・週回数を踏まえたルール提案です。`;
  }

  const missing = ctx.equipment.filter((e) => e.missingThisWeek > 0);
  if (missing.length === 0) {
    return "今週は未計画の必須メンテが見当たりません。前倒しモードや来週の確認も検討してください。";
  }

  return `今週は ${missing.length} 件の設備で計画不足があります。優先は「${missing[0].name}（${missing[0].taskType}）」です。詳しくは「今日何のメンテ？」と聞いてください。`;
}
