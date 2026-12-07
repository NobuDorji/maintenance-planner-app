import { isOpenAiConfigured } from "@/lib/ai/openai";

export async function GET() {
  return Response.json({
    aiConfigured: isOpenAiConfigured(),
    model: process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini",
  });
}
