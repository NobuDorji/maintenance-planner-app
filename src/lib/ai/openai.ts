export type AiGenerateResult =
  | { ok: true; text: string }
  | { ok: false; reason: "missing_key" | "api_error"; message: string };

function friendlyApiError(status: number, body: string): string {
  try {
    const parsed = JSON.parse(body) as {
      error?: { message?: string; code?: string; type?: string };
    };
    const code = parsed.error?.code;
    const msg = parsed.error?.message ?? "";
    if (status === 429 || code === "insufficient_quota") {
      return "OpenAIの利用枠・請求設定を確認してください（クォータ不足）。ルールベースで回答します。";
    }
    if (status === 401) {
      return "APIキーが無効です。.env の OPENAI_API_KEY を確認してください。";
    }
    if (msg) return `${msg}（HTTP ${status}）`;
  } catch {
    /* 非JSON */
  }
  return `OpenAI API エラー（HTTP ${status}）。ルールベースで回答します。`;
}

export function isOpenAiConfigured() {
  return Boolean(process.env.OPENAI_API_KEY?.trim());
}

export async function generateAiText(system: string, user: string): Promise<AiGenerateResult> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    return {
      ok: false,
      reason: "missing_key",
      message: "OPENAI_API_KEY が未設定です。",
    };
  }

  const model = process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini";

  try {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: 0.4,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    });

    if (!response.ok) {
      const body = await response.text();
      console.error("OpenAI API error", response.status, body);
      return {
        ok: false,
        reason: "api_error",
        message: friendlyApiError(response.status, body),
      };
    }

    const data = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const text = data.choices?.[0]?.message?.content?.trim();
    if (!text) {
      return {
        ok: false,
        reason: "api_error",
        message: "OpenAI から空の応答が返りました。",
      };
    }
    return { ok: true, text };
  } catch (error) {
    console.error("OpenAI request failed", error);
    return {
      ok: false,
      reason: "api_error",
      message: "OpenAI への接続に失敗しました。ネットワークを確認してください。",
    };
  }
}
