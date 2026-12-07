import { getWeekStart } from "@/lib/date";
import { loadPlannerAiContext } from "@/lib/ai/plannerContext";
import { buildWeekProposals } from "@/lib/ai/recommendations";

export async function POST(request: Request) {
  const body = (await request.json()) as { weekStart?: string };
  const weekStart = getWeekStart(
    body.weekStart ? new Date(body.weekStart) : new Date(),
  );

  const ctx = await loadPlannerAiContext(weekStart);
  const proposals = buildWeekProposals(ctx);

  return Response.json({
    weekStart: ctx.weekStartIso,
    proposals,
    count: proposals.length,
  });
}
