"use client";

import { useCallback, useEffect, useState } from "react";

type TodayRecommendation = {
  equipmentId: number;
  name: string;
  taskType: string;
  reason: string;
  suggestedDay: string;
  suggestedSlot: string;
};

type WeekProposal = {
  equipmentId: number;
  name: string;
  taskType: string;
  day: string;
  slot: string;
  reason: string;
};

type ChatMessage = {
  role: "user" | "assistant";
  text: string;
};

type AiPlannerPanelProps = {
  weekStartIso: string;
  onApplied: () => void | Promise<void>;
};

export function AiPlannerPanel({ weekStartIso, onApplied }: AiPlannerPanelProps) {
  const [open, setOpen] = useState(true);
  const [chatInput, setChatInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "assistant",
      text: "メンテの相談ができます。「今日何のメンテナンスしたらいい？」などと聞いてください。",
    },
  ]);
  const [todayPicks, setTodayPicks] = useState<TodayRecommendation[]>([]);
  const [proposals, setProposals] = useState<WeekProposal[]>([]);
  const [showProposalModal, setShowProposalModal] = useState(false);
  const [loadingChat, setLoadingChat] = useState(false);
  const [loadingToday, setLoadingToday] = useState(false);
  const [loadingPropose, setLoadingPropose] = useState(false);
  const [loadingApply, setLoadingApply] = useState(false);
  const [usedAi, setUsedAi] = useState<boolean | null>(null);
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [panelError, setPanelError] = useState("");

  useEffect(() => {
    void (async () => {
      try {
        const response = await fetch("/api/ai/status", { cache: "no-store" });
        const data = (await response.json()) as { aiConfigured?: boolean };
        if (response.ok) setAiConfigured(data.aiConfigured ?? false);
      } catch {
        /* 無視 */
      }
    })();
  }, []);

  const fetchToday = useCallback(async () => {
    setLoadingToday(true);
    setPanelError("");
    try {
      const response = await fetch("/api/ai/advise", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          weekStart: weekStartIso,
          message: "今日何のメンテナンスしたらいい？",
        }),
      });
      const data = (await response.json()) as {
        error?: string;
        todayRecommendations?: TodayRecommendation[];
        reply?: string;
        usedAi?: boolean;
        aiConfigured?: boolean;
        aiErrorMessage?: string | null;
      };
      if (!response.ok) {
        setPanelError(data.error ?? "おすすめの取得に失敗しました。");
        return;
      }
      setTodayPicks(data.todayRecommendations ?? []);
      setUsedAi(data.usedAi ?? false);
      if (data.aiConfigured != null) setAiConfigured(data.aiConfigured);
      setAiNotice(data.aiErrorMessage ?? null);
      if (data.reply) {
        setMessages((prev) => [...prev, { role: "assistant", text: data.reply! }]);
      }
    } catch {
      setPanelError("おすすめの取得に失敗しました。");
    } finally {
      setLoadingToday(false);
    }
  }, [weekStartIso]);

  const sendChat = useCallback(async () => {
    const text = chatInput.trim();
    if (!text || loadingChat) return;
    setChatInput("");
    setMessages((prev) => [...prev, { role: "user", text }]);
    setLoadingChat(true);
    setPanelError("");
    try {
      const response = await fetch("/api/ai/advise", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ weekStart: weekStartIso, message: text }),
      });
      const data = (await response.json()) as {
        error?: string;
        reply?: string;
        todayRecommendations?: TodayRecommendation[];
        usedAi?: boolean;
        aiConfigured?: boolean;
        aiErrorMessage?: string | null;
      };
      if (!response.ok) {
        setPanelError(data.error ?? "相談に失敗しました。");
        return;
      }
      setUsedAi(data.usedAi ?? false);
      if (data.aiConfigured != null) setAiConfigured(data.aiConfigured);
      setAiNotice(data.aiErrorMessage ?? null);
      if (data.todayRecommendations?.length) {
        setTodayPicks(data.todayRecommendations);
      }
      setMessages((prev) => [
        ...prev,
        { role: "assistant", text: data.reply ?? "回答を生成できませんでした。" },
      ]);
    } catch {
      setPanelError("相談に失敗しました。");
    } finally {
      setLoadingChat(false);
    }
  }, [chatInput, loadingChat, weekStartIso]);

  const proposeWeek = useCallback(async () => {
    setLoadingPropose(true);
    setPanelError("");
    try {
      const response = await fetch("/api/ai/propose-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ weekStart: weekStartIso }),
      });
      const data = (await response.json()) as {
        error?: string;
        proposals?: WeekProposal[];
      };
      if (!response.ok) {
        setPanelError(data.error ?? "提案の生成に失敗しました。");
        return;
      }
      setProposals(data.proposals ?? []);
      setShowProposalModal(true);
    } catch {
      setPanelError("提案の生成に失敗しました。");
    } finally {
      setLoadingPropose(false);
    }
  }, [weekStartIso]);

  const applyProposals = useCallback(async () => {
    if (proposals.length === 0) return;
    setLoadingApply(true);
    setPanelError("");
    try {
      const response = await fetch("/api/ai/apply-proposals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ weekStart: weekStartIso, proposals }),
      });
      const data = (await response.json()) as {
        error?: string;
        createdCount?: number;
        skippedCount?: number;
      };
      if (!response.ok) {
        setPanelError(data.error ?? "提案の適用に失敗しました。");
        return;
      }
      setShowProposalModal(false);
      setProposals([]);
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: `提案を ${data.createdCount ?? 0} 件登録しました（スキップ ${data.skippedCount ?? 0} 件）。`,
        },
      ]);
      await onApplied();
    } catch {
      setPanelError("提案の適用に失敗しました。");
    } finally {
      setLoadingApply(false);
    }
  }, [onApplied, proposals, weekStartIso]);

  return (
    <>
      <section className="rounded-xl border border-violet-200 bg-violet-50/60 p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-violet-950">AIメンテ相談</h2>
            <p className="text-xs text-violet-800/90">
              手動計画の傾向と期限から提案します（確認後に登録）
            </p>
          </div>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-violet-900 ring-1 ring-violet-300"
          >
            {open ? "閉じる" : "開く"}
          </button>
        </div>

        {open ? (
          <div className="mt-3 space-y-3">
            {aiConfigured === false ? (
              <p className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] text-amber-900">
                OPENAI_API_KEY が未設定です。.env にキーを入れて dev サーバーを再起動してください。
              </p>
            ) : null}
            {aiConfigured === true && usedAi === false && aiNotice ? (
              <p className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] text-amber-900">
                {aiNotice}
              </p>
            ) : null}
            {aiConfigured === true && usedAi === true ? (
              <p className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] text-emerald-900">
                AI文章モードで動作中です
              </p>
            ) : null}
            {panelError ? (
              <p className="rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-xs text-rose-800">
                {panelError}
              </p>
            ) : null}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void fetchToday()}
                disabled={loadingToday}
                className="rounded-lg bg-violet-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-800 disabled:opacity-60"
              >
                {loadingToday ? "取得中…" : "今日のおすすめ"}
              </button>
              <button
                type="button"
                onClick={() => void proposeWeek()}
                disabled={loadingPropose}
                className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-violet-900 ring-1 ring-violet-300 hover:bg-violet-100 disabled:opacity-60"
              >
                {loadingPropose ? "提案中…" : "今週をAI提案"}
              </button>
            </div>

            {todayPicks.length > 0 ? (
              <ul className="space-y-2">
                {todayPicks.map((t, i) => (
                  <li
                    key={`${t.equipmentId}-${i}`}
                    className="rounded-lg border border-violet-200 bg-white p-2 text-xs text-slate-800"
                  >
                    <p className="font-semibold text-slate-900">
                      {i + 1}. {t.name}（{t.taskType}）
                    </p>
                    <p className="mt-0.5 text-violet-800">
                      候補: {t.suggestedDay} / {t.suggestedSlot}
                    </p>
                    <p className="mt-0.5 text-slate-600">{t.reason}</p>
                  </li>
                ))}
              </ul>
            ) : null}

            <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border border-violet-200 bg-white p-2">
              {messages.map((m, i) => (
                <div
                  key={`${m.role}-${i}`}
                  className={`rounded-md px-2 py-1.5 text-xs ${
                    m.role === "user"
                      ? "ml-6 bg-slate-100 text-slate-800"
                      : "mr-4 bg-violet-100 text-violet-950"
                  }`}
                >
                  {m.text}
                </div>
              ))}
            </div>

            <div className="flex gap-2">
              <input
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void sendChat();
                  }
                }}
                placeholder="例: 今日何のメンテナンスしたらいい？"
                className="min-w-0 flex-1 rounded-lg border border-violet-200 bg-white px-3 py-2 text-sm text-slate-800"
              />
              <button
                type="button"
                onClick={() => void sendChat()}
                disabled={loadingChat}
                className="shrink-0 rounded-lg bg-violet-700 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-800 disabled:opacity-60"
              >
                送信
              </button>
            </div>
          </div>
        ) : null}
      </section>

      {showProposalModal ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setShowProposalModal(false)}
          role="presentation"
        >
          <div
            className="max-h-[85vh] w-full max-w-lg overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
              <h3 className="text-base font-bold text-slate-900">AIの週間提案</h3>
              <p className="text-xs text-slate-600">
                過去の手動計画傾向を参考にした案です。内容を確認してから登録してください。
              </p>
            </div>
            <ul className="max-h-[50vh] space-y-2 overflow-y-auto p-4">
              {proposals.length === 0 ? (
                <li className="text-sm text-slate-600">提案できる未計画がありません。</li>
              ) : (
                proposals.map((p, i) => (
                  <li
                    key={`${p.equipmentId}-${p.day}-${p.slot}-${i}`}
                    className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm"
                  >
                    <p className="font-semibold text-slate-900">
                      {p.name}（{p.taskType}）
                    </p>
                    <p className="mt-1 text-slate-700">
                      {p.day} / {p.slot}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">{p.reason}</p>
                  </li>
                ))
              )}
            </ul>
            <div className="flex justify-end gap-2 border-t border-slate-200 p-4">
              <button
                type="button"
                onClick={() => setShowProposalModal(false)}
                className="rounded-lg bg-white px-4 py-2 text-sm text-slate-700 ring-1 ring-slate-300"
              >
                キャンセル
              </button>
              <button
                type="button"
                onClick={() => void applyProposals()}
                disabled={loadingApply || proposals.length === 0}
                className="rounded-lg bg-violet-700 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-800 disabled:opacity-60"
              >
                {loadingApply ? "登録中…" : `${proposals.length} 件を計画に追加`}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
