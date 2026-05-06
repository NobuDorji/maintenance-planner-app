"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type TeamMember = {
  id: number;
  name: string;
};

export default function MembersPage() {
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [newMemberName, setNewMemberName] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");

  const fetchMembers = async () => {
    const response = await fetch("/api/team-members", { cache: "no-store" });
    if (!response.ok) throw new Error("班員一覧の取得に失敗しました。");
    const data = (await response.json()) as { members: TeamMember[] };
    setMembers(data.members);
  };

  useEffect(() => {
    (async () => {
      try {
        setIsLoading(true);
        setErrorMessage("");
        await fetchMembers();
      } catch (error) {
        setErrorMessage(
          error instanceof Error ? error.message : "班員取得でエラーが発生しました。",
        );
      } finally {
        setIsLoading(false);
      }
    })();
  }, []);

  const addMember = async () => {
    const name = newMemberName.trim();
    if (!name) return;

    const response = await fetch("/api/team-members", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    const data = (await response.json()) as { member?: TeamMember; error?: string };
    if (!response.ok || !data.member) {
      setErrorMessage(data.error ?? "班員の登録に失敗しました。");
      return;
    }

    setMembers((prev) => [...prev, data.member as TeamMember]);
    setNewMemberName("");
  };

  const deleteMember = async (id: number) => {
    const response = await fetch(`/api/team-members/${id}`, { method: "DELETE" });
    if (!response.ok) {
      setErrorMessage("班員の削除に失敗しました。");
      return;
    }
    setMembers((prev) => prev.filter((member) => member.id !== id));
  };

  return (
    <main className="min-h-screen bg-slate-50 p-6">
      <div className="mx-auto max-w-3xl space-y-4">
        <header className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">班員マスタ</h1>
            <p className="text-sm text-slate-600">班員の追加・削除を管理します。</p>
          </div>
          <Link
            href="/"
            className="rounded bg-slate-700 px-3 py-2 text-sm text-white hover:bg-slate-800"
          >
            今週の計画へ
          </Link>
        </header>

        {errorMessage ? (
          <p className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-xs text-rose-700">
            {errorMessage}
          </p>
        ) : null}

        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex flex-col gap-2 sm:flex-row">
            <input
              value={newMemberName}
              onChange={(event) => setNewMemberName(event.target.value)}
              placeholder="班員名を追加"
              className="w-full rounded border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-blue-400"
            />
            <button
              type="button"
              onClick={addMember}
              className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700"
            >
              追加
            </button>
          </div>

          {isLoading ? (
            <p className="text-sm text-slate-600">読み込み中...</p>
          ) : (
            <div className="space-y-2">
              {members.map((member) => (
                <div
                  key={member.id}
                  className="flex items-center justify-between rounded border border-slate-200 bg-slate-50 px-3 py-2"
                >
                  <span className="text-sm text-slate-800">{member.name}</span>
                  <button
                    type="button"
                    onClick={() => deleteMember(member.id)}
                    className="rounded bg-white px-2 py-1 text-xs text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50"
                  >
                    削除
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
