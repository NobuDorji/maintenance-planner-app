"use client";

import { useEffect, useMemo, useState } from "react";
import { AppBrandHeader } from "@/components/AppBrandHeader";

type HistoryRow = {
  id: number;
  equipmentName: string;
  taskType: string;
  doneAt: string;
  doneBy: string;
  intervalDays: number | null;
  note: string;
};

function formatDoneAtShort(iso: string) {
  const d = new Date(iso);
  const datePart = d.toLocaleDateString("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  });
  const timePart = d.toLocaleTimeString("ja-JP", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return `${datePart} ${timePart}`;
}

function HistoryRowCard({ row }: { row: HistoryRow }) {
  return (
    <article className="rounded-lg border border-slate-200 bg-slate-50/80 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="min-w-0 flex-1 text-sm font-semibold leading-snug text-slate-900">
          {row.equipmentName}
        </h3>
        <span className="shrink-0 rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-700">
          {row.taskType}
        </span>
      </div>
      <p className="mt-2 text-sm font-semibold text-slate-800">{formatDoneAtShort(row.doneAt)}</p>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-xs text-slate-700">
        <dt className="text-slate-500">実施者</dt>
        <dd className="min-w-0 break-words">{row.doneBy}</dd>
        <dt className="text-slate-500">前回から</dt>
        <dd>{row.intervalDays === null ? "-" : `${row.intervalDays} 日`}</dd>
        {row.note ? (
          <>
            <dt className="text-slate-500">メモ</dt>
            <dd className="min-w-0 break-words">{row.note}</dd>
          </>
        ) : null}
      </dl>
    </article>
  );
}

export default function HistoryPage() {
  const [rows, setRows] = useState<HistoryRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [selectedTaskTypeTab, setSelectedTaskTypeTab] = useState<string>("ALL");

  const taskTypeTabs = useMemo(
    () => Array.from(new Set(rows.map((row) => row.taskType))).sort(),
    [rows],
  );

  const filteredRows = useMemo(
    () =>
      selectedTaskTypeTab === "ALL"
        ? rows
        : rows.filter((row) => row.taskType === selectedTaskTypeTab),
    [rows, selectedTaskTypeTab],
  );

  useEffect(() => {
    if (selectedTaskTypeTab !== "ALL" && !taskTypeTabs.includes(selectedTaskTypeTab)) {
      setSelectedTaskTypeTab("ALL");
    }
  }, [taskTypeTabs, selectedTaskTypeTab]);

  useEffect(() => {
    (async () => {
      try {
        setIsLoading(true);
        const response = await fetch("/api/maintenance-history", { cache: "no-store" });
        if (!response.ok) throw new Error("履歴の取得に失敗しました。");
        const data = (await response.json()) as { rows: HistoryRow[] };
        setRows(data.rows);
      } catch (error) {
        setErrorMessage(
          error instanceof Error ? error.message : "履歴取得でエラーが発生しました。",
        );
      } finally {
        setIsLoading(false);
      }
    })();
  }, []);

  return (
    <main className="min-h-screen bg-slate-50 p-4 sm:p-6">
      <div className="mx-auto min-w-0 max-w-7xl space-y-4">
        <AppBrandHeader
          pageTitle="実行履歴"
          description="全設備の実行状況と実行間隔を確認できます。"
        />

        {errorMessage ? (
          <p className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-xs text-rose-700">
            {errorMessage}
          </p>
        ) : null}

        {isLoading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
            読み込み中...
          </div>
        ) : (
          <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-slate-500">作業名で絞り込み</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedTaskTypeTab("ALL")}
                    className={`rounded px-2 py-1 text-xs ring-1 ${
                      selectedTaskTypeTab === "ALL"
                        ? "bg-slate-700 text-white ring-slate-700"
                        : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    すべて
                  </button>
                  {taskTypeTabs.map((taskType) => (
                    <button
                      key={taskType}
                      type="button"
                      onClick={() => setSelectedTaskTypeTab(taskType)}
                      className={`rounded px-2 py-1 text-xs ring-1 ${
                        selectedTaskTypeTab === taskType
                          ? "bg-slate-700 text-white ring-slate-700"
                          : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      {taskType}
                    </button>
                  ))}
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
                表示 {filteredRows.length} 件
                {selectedTaskTypeTab !== "ALL" ? ` / 全 ${rows.length} 件` : ""}
              </span>
            </div>

            {rows.length === 0 ? (
              <p className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
                実行履歴はまだありません。
              </p>
            ) : filteredRows.length === 0 ? (
              <p className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
                選択した作業名の履歴はありません。
              </p>
            ) : (
              <>
                {/* スマホ: 1件ずつカード（表は細い画面で文字が縦に割れるため） */}
                <ul className="flex flex-col gap-3 md:hidden">
                  {filteredRows.map((row) => (
                    <li key={row.id}>
                      <HistoryRowCard row={row} />
                    </li>
                  ))}
                </ul>

                {/* PC・タブレット横: 従来の表 */}
                <div className="hidden overflow-x-auto rounded-lg border border-slate-200 md:block">
                  <table className="min-w-full text-sm text-slate-900">
                    <thead className="bg-slate-100 text-slate-900">
                      <tr>
                        <th className="px-3 py-2 text-left font-semibold">設備</th>
                        <th className="px-3 py-2 text-left font-semibold">作業</th>
                        <th className="px-3 py-2 text-left font-semibold">実行日時</th>
                        <th className="px-3 py-2 text-left font-semibold">実施者</th>
                        <th className="px-3 py-2 text-left font-semibold">前回からの間隔</th>
                        <th className="px-3 py-2 text-left font-semibold">メモ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredRows.map((row) => (
                        <tr key={row.id} className="border-t border-slate-200 text-slate-800">
                          <td className="px-3 py-2">{row.equipmentName}</td>
                          <td className="px-3 py-2">{row.taskType}</td>
                          <td className="px-3 py-2">
                            <span className="font-semibold">
                              {new Date(row.doneAt).toLocaleString("ja-JP", {
                                year: "numeric",
                                month: "2-digit",
                                day: "2-digit",
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </span>
                          </td>
                          <td className="px-3 py-2">{row.doneBy}</td>
                          <td className="px-3 py-2">
                            {row.intervalDays === null ? "-" : `${row.intervalDays} 日`}
                          </td>
                          <td className="px-3 py-2">{row.note || "-"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
