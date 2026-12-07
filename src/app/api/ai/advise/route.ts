import { getWeekStart } from "@/lib/date";
import { loadPlannerAiContext } from "@/lib/ai/plannerContext";
import { generateAiText } from "@/lib/ai/openai";
import {
  buildTodayRecommendations,
  fallbackAdviseReply,
  formatContextSummary,
} from "@/lib/ai/recommendations";

export async function POST(request: Request) {
  const body = (await request.json()) as { message?: string; weekStart?: string };
  const message = body.message?.trim();
  if (!message) {
    return Response.json({ error: "メッセージを入力してください。" }, { status: 400 });
  }

  const weekStart = getWeekStart(
    body.weekStart ? new Date(body.weekStart) : new Date(),
  );
  const ctx = await loadPlannerAiContext(weekStart);
  const todayPicks = buildTodayRecommendations(ctx, 3);

  const system = `あなたは上塗りメンテナンス管理アプリの計画アシスタントです。
現場向けに短く、具体的に、日本語で答えてください。
必ず提供されたデータの範囲で答え、存在しない設備名は作らないでください。
非稼働日・週回数・手動計画の傾向を尊重してください。`;

  const user = `${formatContextSummary(ctx)}

【今日のルールベースおすすめ（上位3件）】
${todayPicks.length === 0 ? "なし" : todayPicks.map((t, i) => `${i + 1}. ${t.name}（${t.taskType}） ${t.suggestedDay}/${t.suggestedSlot} - ${t.reason}`).join("\n")}

【ユーザーの質問】
${message}`;

  const aiResult = await generateAiText(system, user);
  const reply = aiResult.ok
    ? aiResult.text
    : fallbackAdviseReply(ctx, message, todayPicks);

  return Response.json({
    reply,
    todayRecommendations: todayPicks,
    usedAi: aiResult.ok,
    aiConfigured: aiResult.ok || aiResult.reason === "api_error",
    aiError: aiResult.ok ? null : aiResult.reason,
    aiErrorMessage: aiResult.ok ? null : aiResult.message,
  });
}
