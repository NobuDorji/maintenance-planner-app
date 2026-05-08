"use client";

import Link from "next/link";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";

type Equipment = {
  id: number;
  name: string;
  location: string;
  taskType: string;
  cycleDays: number;
  lastDoneAt: string;
};

const emptyForm = {
  name: "",
  location: "",
  taskType: "",
  cycleDays: 7,
  lastDoneAt: "",
};

const SUGGESTION_STORAGE_KEY = "maintenance-items-suggest-v1";
const SUGGESTION_CAP = 48;

type StoredSuggestions = {
  names: string[];
  locations: string[];
  taskTypes: string[];
};

const emptyStored: StoredSuggestions = { names: [], locations: [], taskTypes: [] };

function loadStoredSuggestions(): StoredSuggestions {
  if (typeof window === "undefined") return emptyStored;
  try {
    const raw = localStorage.getItem(SUGGESTION_STORAGE_KEY);
    if (!raw) return emptyStored;
    const p = JSON.parse(raw) as Partial<StoredSuggestions>;
    return {
      names: Array.isArray(p.names) ? p.names.filter((x) => typeof x === "string") : [],
      locations: Array.isArray(p.locations)
        ? p.locations.filter((x) => typeof x === "string")
        : [],
      taskTypes: Array.isArray(p.taskTypes)
        ? p.taskTypes.filter((x) => typeof x === "string")
        : [],
    };
  } catch {
    return emptyStored;
  }
}

function mergeRecent(list: string[], add: string, cap: number) {
  const t = add.trim();
  if (!t) return list;
  const next = [t, ...list.filter((x) => x.trim() !== t)];
  return next.slice(0, cap);
}

function uniqueSorted(values: Iterable<string>) {
  const set = new Set<string>();
  for (const v of values) {
    const t = v.trim();
    if (t) set.add(t);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, "ja"));
}

type SuggestField = "name" | "location" | "taskType";

const fieldClearButtonClass =
  "absolute right-1 top-1/2 z-10 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-base leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-700";

function filterSuggestionCandidates(candidates: string[], query: string, max: number) {
  const q = query.trim().toLowerCase();
  const list = !q ? candidates : candidates.filter((c) => c.toLowerCase().includes(q));
  return list.slice(0, max);
}

type FormSuggestInputProps = {
  value: string;
  onChange: (next: string) => void;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
  placeholder: string;
  candidates: string[];
  panelOpen: boolean;
  onSuggestFocus: () => void;
  onSuggestBlurSchedule: () => void;
  onPick: (text: string) => void;
};

function FormSuggestInput({
  value,
  onChange,
  onKeyDown,
  placeholder,
  candidates,
  panelOpen,
  onSuggestFocus,
  onSuggestBlurSchedule,
  onPick,
}: FormSuggestInputProps) {
  const filtered = useMemo(
    () => filterSuggestionCandidates(candidates, value, 20),
    [candidates, value],
  );

  const showClear = value.trim() !== "";

  return (
    <div className="relative">
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        onFocus={onSuggestFocus}
        onBlur={onSuggestBlurSchedule}
        placeholder={placeholder}
        autoComplete="off"
        className="w-full rounded border border-slate-300 bg-white py-2 pl-2 pr-9 text-sm text-slate-800 placeholder:text-slate-500"
      />
      {showClear ? (
        <button
          type="button"
          tabIndex={-1}
          title="この欄をクリア"
          aria-label="この欄をクリア"
          className={fieldClearButtonClass}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onChange("")}
        >
          ×
        </button>
      ) : null}
      {panelOpen && filtered.length > 0 ? (
        <div
          className="absolute left-0 right-0 top-full z-20 mt-0.5 max-h-28 overflow-y-auto rounded-md border border-slate-200 bg-white py-0.5 shadow-md ring-1 ring-black/5"
          role="listbox"
        >
          {filtered.map((text) => (
            <button
              key={text}
              type="button"
              role="option"
              title={text}
              className="block w-full truncate px-2 py-1 text-left text-xs text-slate-600 hover:bg-slate-50"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onPick(text)}
            >
              {text}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export default function MaintenanceItemsPage() {
  const [equipment, setEquipment] = useState<Equipment[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [selectedLocationTab, setSelectedLocationTab] = useState<string>("ALL");
  const [submitPulse, setSubmitPulse] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [suggestField, setSuggestField] = useState<SuggestField | null>(null);
  const [storedSuggestions, setStoredSuggestions] = useState<StoredSuggestions>(emptyStored);
  const formFieldsRowRef = useRef<HTMLDivElement>(null);
  const suggestCloseTimerRef = useRef<number | null>(null);

  const scheduleSuggestClose = () => {
    if (suggestCloseTimerRef.current) window.clearTimeout(suggestCloseTimerRef.current);
    suggestCloseTimerRef.current = window.setTimeout(() => {
      setSuggestField(null);
      suggestCloseTimerRef.current = null;
    }, 200);
  };

  const cancelSuggestClose = () => {
    if (suggestCloseTimerRef.current) {
      window.clearTimeout(suggestCloseTimerRef.current);
      suggestCloseTimerRef.current = null;
    }
  };

  const openSuggest = (field: SuggestField) => {
    cancelSuggestClose();
    setSuggestField(field);
  };

  /** 左右矢印で横並びの入力へ移動（テキスト・数値はカーソルが端のときのみ） */
  const handleFormFieldArrowNav = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;

    const field = e.currentTarget;
    const row = formFieldsRowRef.current;
    if (!row) return;

    const fields = [...row.querySelectorAll<HTMLInputElement>("input")];
    const idx = fields.indexOf(field);
    if (idx < 0) return;

    const atBoundaryForOut = (goNext: boolean) => {
      if (field.type === "date") return true;
      if (field.type === "number" || field.type === "text" || field.type === "") {
        const len = field.value.length;
        const start = field.selectionStart ?? 0;
        const end = field.selectionEnd ?? 0;
        if (start !== end) return false;
        return goNext ? start === len : start === 0;
      }
      return false;
    };

    if (e.key === "ArrowRight" && idx < fields.length - 1 && atBoundaryForOut(true)) {
      e.preventDefault();
      fields[idx + 1]?.focus();
    }
    if (e.key === "ArrowLeft" && idx > 0 && atBoundaryForOut(false)) {
      e.preventDefault();
      fields[idx - 1]?.focus();
    }
  };

  const fetchEquipment = async () => {
    const response = await fetch("/api/equipment", { cache: "no-store" });
    if (!response.ok) throw new Error("メンテ項目の取得に失敗しました。");
    const data = (await response.json()) as { equipment: Equipment[] };
    setEquipment(data.equipment);
  };

  useEffect(() => {
    setStoredSuggestions(loadStoredSuggestions());
  }, []);

  useEffect(() => {
    (async () => {
      try {
        setIsLoading(true);
        setErrorMessage("");
        await fetchEquipment();
      } catch (error) {
        setErrorMessage(
          error instanceof Error ? error.message : "データ取得でエラーが発生しました。",
        );
      } finally {
        setIsLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (!submitPulse) return;
    const id = window.setTimeout(() => setSubmitPulse(false), 850);
    return () => window.clearTimeout(id);
  }, [submitPulse]);

  const resetForm = () => {
    setForm(emptyForm);
    setEditingId(null);
  };

  const submit = async () => {
    if (!form.name.trim() || !form.location.trim() || !form.taskType.trim()) return;

    const payload = {
      name: form.name.trim(),
      location: form.location.trim(),
      taskType: form.taskType.trim(),
      cycleDays: Number(form.cycleDays),
      lastDoneAt: form.lastDoneAt ? new Date(form.lastDoneAt).toISOString() : undefined,
    };

    const response = await fetch(
      editingId ? `/api/equipment/${editingId}` : "/api/equipment",
      {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
    );
    const raw = await response.text();
    let data: { error?: string } = {};
    if (raw.trim()) {
      try {
        data = JSON.parse(raw) as { error?: string };
      } catch {
        /* 空や HTML エラーなど JSON でない応答 */
      }
    }
    if (!response.ok) {
      setErrorMessage(data.error ?? "保存に失敗しました。");
      return;
    }

    setErrorMessage("");
    await fetchEquipment();
    setStoredSuggestions((prev) => {
      const next: StoredSuggestions = {
        names: mergeRecent(prev.names, form.name, SUGGESTION_CAP),
        locations: mergeRecent(prev.locations, form.location, SUGGESTION_CAP),
        taskTypes: mergeRecent(prev.taskTypes, form.taskType, SUGGESTION_CAP),
      };
      try {
        localStorage.setItem(SUGGESTION_STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ストレージ不可時は無視 */
      }
      return next;
    });
    resetForm();
  };

  const beginEdit = (item: Equipment) => {
    setEditingId(item.id);
    setForm({
      name: item.name,
      location: item.location,
      taskType: item.taskType,
      cycleDays: item.cycleDays,
      lastDoneAt: item.lastDoneAt.slice(0, 10),
    });
  };

  const remove = async (id: number) => {
    setDeletingId(id);
    const minHighlight = new Promise((resolve) => {
      window.setTimeout(resolve, 420);
    });
    const response = await fetch(`/api/equipment/${id}`, { method: "DELETE" });
    await minHighlight;
    if (!response.ok) {
      setErrorMessage("削除に失敗しました。");
      setDeletingId(null);
      return;
    }
    await fetchEquipment();
    setDeletingId(null);
  };

  const nameCandidates = useMemo(
    () =>
      uniqueSorted([
        ...equipment.map((e) => e.name),
        ...storedSuggestions.names,
      ]),
    [equipment, storedSuggestions.names],
  );
  const locationCandidates = useMemo(
    () =>
      uniqueSorted([
        ...equipment.map((e) => e.location),
        ...storedSuggestions.locations,
      ]),
    [equipment, storedSuggestions.locations],
  );
  const taskTypeCandidates = useMemo(
    () =>
      uniqueSorted([
        ...equipment.map((e) => e.taskType),
        ...storedSuggestions.taskTypes,
      ]),
    [equipment, storedSuggestions.taskTypes],
  );

  const locationTabs = Array.from(new Set(equipment.map((item) => item.location)));
  const filteredEquipment =
    selectedLocationTab === "ALL"
      ? equipment
      : equipment.filter((item) => item.location === selectedLocationTab);

  return (
    <main className="min-h-screen bg-slate-50 p-6">
      <div className="mx-auto max-w-7xl space-y-4">
        <header className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">メンテ項目設定</h1>
            <p className="text-sm text-slate-600">
              項目名・工程・作業内容・実行期限（周期）を設定できます。
            </p>
          </div>
          <Link
            href="/"
            className="rounded bg-slate-700 px-3 py-2 text-sm text-white hover:bg-slate-800"
          >
            計画画面へ戻る
          </Link>
        </header>

        {errorMessage ? (
          <p className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-xs text-rose-700">
            {errorMessage}
          </p>
        ) : null}

        <section
          className={`rounded-xl border bg-white p-4 shadow-sm transition-[box-shadow,background-color,border-color] duration-300 ${
            submitPulse
              ? "border-sky-300 bg-sky-50 shadow-md ring-2 ring-sky-300/80"
              : "border-slate-200"
          }`}
        >
          <h2 className="mb-3 text-lg font-semibold text-slate-900">
            {editingId ? "メンテ項目を編集" : "メンテ項目を追加"}
          </h2>
          <p className="mb-2 text-[11px] text-slate-500">
            項目名・工程・作業は、フォーカスすると過去に使った候補が下に出ます（クリックで入力）。
          </p>
          <div ref={formFieldsRowRef} className="grid gap-2 md:grid-cols-5">
            <FormSuggestInput
              value={form.name}
              onChange={(name) => setForm((prev) => ({ ...prev, name }))}
              onKeyDown={handleFormFieldArrowNav}
              placeholder="項目名（例: CCロボット）"
              candidates={nameCandidates}
              panelOpen={suggestField === "name"}
              onSuggestFocus={() => openSuggest("name")}
              onSuggestBlurSchedule={scheduleSuggestClose}
              onPick={(text) => {
                setForm((prev) => ({ ...prev, name: text }));
                cancelSuggestClose();
                setSuggestField(null);
              }}
            />
            <FormSuggestInput
              value={form.location}
              onChange={(location) => setForm((prev) => ({ ...prev, location }))}
              onKeyDown={handleFormFieldArrowNav}
              placeholder="工程（例: CC工程）"
              candidates={locationCandidates}
              panelOpen={suggestField === "location"}
              onSuggestFocus={() => openSuggest("location")}
              onSuggestBlurSchedule={scheduleSuggestClose}
              onPick={(text) => {
                setForm((prev) => ({ ...prev, location: text }));
                cancelSuggestClose();
                setSuggestField(null);
              }}
            />
            <FormSuggestInput
              value={form.taskType}
              onChange={(taskType) => setForm((prev) => ({ ...prev, taskType }))}
              onKeyDown={handleFormFieldArrowNav}
              placeholder="作業（例: ガン先タイツ交換）"
              candidates={taskTypeCandidates}
              panelOpen={suggestField === "taskType"}
              onSuggestFocus={() => openSuggest("taskType")}
              onSuggestBlurSchedule={scheduleSuggestClose}
              onPick={(text) => {
                setForm((prev) => ({ ...prev, taskType: text }));
                cancelSuggestClose();
                setSuggestField(null);
              }}
            />
            <div className="relative">
              <input
                type="number"
                min={1}
                value={form.cycleDays}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, cycleDays: Number(event.target.value) }))
                }
                onKeyDown={handleFormFieldArrowNav}
                placeholder="周期(日)"
                className="w-full rounded border border-slate-300 bg-white py-2 pl-2 pr-9 text-sm text-slate-800 placeholder:text-slate-500"
              />
              {form.cycleDays !== emptyForm.cycleDays ? (
                <button
                  type="button"
                  tabIndex={-1}
                  title="周期を初期値に戻す"
                  aria-label="周期を初期値に戻す"
                  className={fieldClearButtonClass}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() =>
                    setForm((prev) => ({ ...prev, cycleDays: emptyForm.cycleDays }))
                  }
                >
                  ×
                </button>
              ) : null}
            </div>
            <div className="relative">
              <input
                type="date"
                value={form.lastDoneAt}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, lastDoneAt: event.target.value }))
                }
                onKeyDown={handleFormFieldArrowNav}
                className="w-full rounded border border-slate-300 bg-white py-2 pl-2 pr-9 text-sm text-slate-800"
              />
              {form.lastDoneAt !== "" ? (
                <button
                  type="button"
                  tabIndex={-1}
                  title="前回実施日をクリア"
                  aria-label="前回実施日をクリア"
                  className={fieldClearButtonClass}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setForm((prev) => ({ ...prev, lastDoneAt: "" }))}
                >
                  ×
                </button>
              ) : null}
            </div>
          </div>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => {
                setSubmitPulse(true);
                void submit();
              }}
              className="rounded bg-blue-600 px-4 py-2 text-sm text-white transition-[background-color,transform] hover:bg-blue-700 focus-visible:outline-none active:scale-[0.98]"
            >
              {editingId ? "更新" : "追加"}
            </button>
            {editingId ? (
              <button
                type="button"
                onClick={resetForm}
                className="rounded bg-white px-4 py-2 text-sm text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50"
              >
                キャンセル
              </button>
            ) : null}
          </div>
        </section>

        <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 bg-slate-50 p-3">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSelectedLocationTab("ALL")}
                className={`rounded px-2 py-1 text-xs ring-1 ${
                  selectedLocationTab === "ALL"
                    ? "bg-slate-700 text-white ring-slate-700"
                    : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50"
                }`}
              >
                すべて
              </button>
              {locationTabs.map((location) => (
                <button
                  key={location}
                  type="button"
                  onClick={() => setSelectedLocationTab(location)}
                  className={`rounded px-2 py-1 text-xs ring-1 ${
                    selectedLocationTab === location
                      ? "bg-slate-700 text-white ring-slate-700"
                      : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50"
                  }`}
                >
                  {location}
                </button>
              ))}
            </div>
          </div>
          <table className="min-w-full text-sm text-slate-800">
            <thead className="bg-slate-100 text-slate-900">
              <tr>
                <th className="px-3 py-2 text-left">項目名</th>
                <th className="px-3 py-2 text-left">作業内容</th>
                <th className="px-3 py-2 text-left">周期(日)</th>
                <th className="px-3 py-2 text-left">前回実施日</th>
                <th className="px-3 py-2 text-left">操作</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td className="px-3 py-2 text-slate-600" colSpan={5}>
                    読み込み中...
                  </td>
                </tr>
              ) : (
                filteredEquipment.map((item) => (
                  <tr
                    key={item.id}
                    className={`border-t transition-[background-color,box-shadow] duration-300 ${
                      deletingId === item.id
                        ? "border-rose-300 bg-rose-50 shadow-[inset_0_0_0_2px_rgba(244,63,94,0.35)]"
                        : "border-slate-200"
                    }`}
                  >
                    <td className="px-3 py-2">{item.name}</td>
                    <td className="px-3 py-2">{item.taskType}</td>
                    <td className="px-3 py-2">{item.cycleDays}</td>
                    <td className="px-3 py-2">
                      {new Date(item.lastDoneAt).toLocaleDateString("ja-JP")}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => beginEdit(item)}
                          className="rounded bg-white px-2 py-1 text-xs text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50"
                        >
                          編集
                        </button>
                        <button
                          type="button"
                          onClick={() => remove(item.id)}
                          disabled={deletingId === item.id}
                          className="rounded bg-white px-2 py-1 text-xs text-rose-700 ring-1 ring-rose-300 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          削除
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </section>
      </div>
    </main>
  );
}
