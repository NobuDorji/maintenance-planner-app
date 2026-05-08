"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type HistoryRow = {
  id: number;
  equipmentName: string;
  taskType: string;
  doneAt: string;
  doneBy: string;
  intervalDays: number | null;
  note: string;
};

export default function HistoryPage() {
  const [rows, setRows] = useState<HistoryRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");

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
    <main className="min-h-screen bg-slate-50 p-6">
      <div className="mx-auto max-w-7xl space-y-4">
        <header className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">メンテ実行履歴</h1>
            <p className="text-sm text-slate-600">全設備の実行状況と実行間隔を確認できます。</p>
          </div>
          <Link
            href="/"
            className="rounded bg-blue-600 px-3 py-2 text-sm text-white hover:bg-blue-700"
          >
            今週の計画へ
          </Link>
        </header>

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
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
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
                {rows.map((row) => (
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
        )}
      </div>
    </main>
  );
}
